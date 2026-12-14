import { borrowTurnIds } from '../services/borrowPriority';
import { isManualSlotStatus } from '../services/slotState';
import { Router, Request, Response } from 'express';
import { DeliveryStatus, SchedulerJobTrigger, SlotStatus, GoodsType, VehicleType, Prisma } from '@prisma/client';
import { getVNDateKey, getVNDateRangeUtc } from '../lib/dateVN';
import { prisma } from '../lib/prisma';
import { asyncHandler } from '../lib/asyncHandler';
import { authenticate, requireRole, enforceScope } from '../middleware/auth';
import { getCallHistoryCounts } from '../modules/history/historyRepository';
import { closeDailyDeliveries } from '../modules/scheduler/deliveryJobs';
import { roleHasUnitOperationScope } from '../domain/permissions';
import { compareSlotsForDisplay } from '../domain/slotCode';
import { toPublicDelivery } from '../domain/publicDeliveryView';
import { findManualCallSlotsWithCapacity } from '../services/manualCallDelivery';

const router = Router();

type DashboardUnitConfig = {
  id: string;
  unit: string;
  displayName: string;
  shortName: string;
  icon: string | null;
  logoUrl: string | null;
  primaryColor: string;
  businessLocationId: string;
};

async function resolveDashboardUnits(req: Request): Promise<DashboardUnitConfig[]> {
  const scope = req.scope!;
  const businessLocationId = scope.businessLocationId;
  if (!businessLocationId) return [];

  const allowedUnitIds = req.user && req.user.role !== 'SUPERADMIN' && roleHasUnitOperationScope(req.user.role)
    ? req.user.operationUnits
        .filter((unit) => unit.isActive && unit.businessLocationId === businessLocationId)
        .map((unit) => unit.id)
    : null;

  if (allowedUnitIds && allowedUnitIds.length === 0) return [];

  return prisma.unitConfig.findMany({
    where: {
      businessLocationId,
      isActive: true,
      ...(scope.unitConfigId ? { id: scope.unitConfigId } : {}),
      ...(allowedUnitIds ? { id: { in: allowedUnitIds } } : {}),
    },
    select: {
      id: true,
      unit: true,
      displayName: true,
      shortName: true,
      icon: true,
      logoUrl: true,
      primaryColor: true,
      businessLocationId: true,
    },
    orderBy: { unit: 'asc' },
  });
}

function scopedDeliveryWhere(
  units: DashboardUnitConfig[],
  base: Record<string, unknown>,
) {
  if (units.length === 0) return { AND: [base, { id: '__no_unit_scope__' }] };

  const scopeWhere = {
    OR: [
      { unitConfigId: { in: units.map((unit) => unit.id) } },
      {
        assignedSlot: {
          zone: {
            unitConfigId: { in: units.map((unit) => unit.id) },
          },
        },
      },
    ],
  };

  return { AND: [base, scopeWhere] };
}

function scopedSlotWhere(units: DashboardUnitConfig[], base: Record<string, unknown>) {
  if (units.length === 0) return { ...base, id: '__no_unit_scope__' };
  return {
    ...base,
    zone: {
      unitConfigId: { in: units.map((unit) => unit.id) },
    },
  };
}

async function dashboardDailyTotals(units: DashboardUnitConfig[], start: Date, end: Date) {
  if (!units.length) return { registered: 0, checkedIn: 0 };
  const ids = Prisma.join(units.map((unit) => unit.id));
  const [totals] = await prisma.$queryRaw<{ registered: bigint; checkedIn: bigint }[]>(Prisma.sql`
    WITH scoped_deliveries AS (
      SELECT d.created_at AS registered_at, d.checkin_time
      FROM delivery_registrations d
      LEFT JOIN slots s ON s.id = d.assigned_slot_id
      LEFT JOIN zones z ON z.id = s.zone_id
      WHERE (d.unit_config_id IN (${ids}) OR z.unit_config_id IN (${ids}))
        AND (d.created_at >= ${start} AND d.created_at < ${end}
          OR d.checkin_time >= ${start} AND d.checkin_time < ${end})
      UNION ALL
      SELECT h.registered_at, h.checkin_time
      FROM delivery_history h
      WHERE h.unit_config_id IN (${ids}) AND h.business_location_id = ${units[0].businessLocationId}
        AND (h.registered_at >= ${start} AND h.registered_at < ${end}
          OR h.checkin_time >= ${start} AND h.checkin_time < ${end})
        AND NOT EXISTS (SELECT 1 FROM delivery_registrations d WHERE d.id = h.original_delivery_id)
    )
    SELECT COUNT(*) FILTER (WHERE registered_at >= ${start} AND registered_at < ${end}) AS registered,
      COUNT(*) FILTER (WHERE checkin_time >= ${start} AND checkin_time < ${end}) AS "checkedIn"
    FROM scoped_deliveries
  `);
  return { registered: Number(totals.registered), checkedIn: Number(totals.checkedIn) };
}

// GET /api/dashboard/summary
router.get('/summary', authenticate, enforceScope, requireRole('SUPERADMIN', 'ADMIN_LOC', 'ADMIN_OPE', 'RECEIVING'), asyncHandler(async (req: Request, res: Response) => {
  const units = await resolveDashboardUnits(req);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  const [
    waitingCount, freshFoodWaiting, receivingCount,
    slotsOccupied, slotsAvailable,
    totalToday, completedToday, cancelledToday,
    noShowRisk, urgentFreshFood,
    registeredToday, expiredToday, dailyTotals,
  ] = await Promise.all([
    prisma.deliveryRegistration.count({ where: scopedDeliveryWhere(units, { status: DeliveryStatus.WAITING }) }),
    prisma.deliveryRegistration.count({ where: scopedDeliveryWhere(units, { status: DeliveryStatus.WAITING, goodsType: GoodsType.FRESH_FOOD }) }),
    prisma.deliveryRegistration.count({
      where: scopedDeliveryWhere(units, { status: { in: [DeliveryStatus.RECEIVING, DeliveryStatus.AUTO_WAREHOUSE_RECEIVING, DeliveryStatus.CALLED] } }),
    }),
    prisma.slot.count({ where: scopedSlotWhere(units, { status: SlotStatus.OCCUPIED }) }),
    prisma.slot.count({ where: scopedSlotWhere(units, { status: SlotStatus.AVAILABLE }) }),
    prisma.deliveryRegistration.count({ where: scopedDeliveryWhere(units, { createdAt: { gte: today } }) }),
    prisma.deliveryRegistration.count({ where: scopedDeliveryWhere(units, { status: DeliveryStatus.COMPLETED, completedTime: { gte: today } }) }),
    prisma.deliveryRegistration.count({ where: scopedDeliveryWhere(units, { status: DeliveryStatus.CANCELLED, updatedAt: { gte: today } }) }),
    prisma.deliveryRegistration.count({
      where: scopedDeliveryWhere(units, { status: DeliveryStatus.CALLED, calledTime: { lte: new Date(Date.now() - 15 * 60 * 1000) } }),
    }),
    prisma.deliveryRegistration.count({
      where: scopedDeliveryWhere(units, { status: DeliveryStatus.WAITING, goodsType: GoodsType.FRESH_FOOD, checkinTime: { lte: new Date(Date.now() - 25 * 60 * 1000) } }),
    }),
    prisma.deliveryRegistration.count({ where: scopedDeliveryWhere(units, { status: DeliveryStatus.REGISTERED, createdAt: { gte: today } }) }),
    prisma.deliveryRegistration.count({ where: scopedDeliveryWhere(units, { status: 'EXPIRED' as DeliveryStatus, updatedAt: { gte: today } }) }),
    dashboardDailyTotals(units, today, tomorrow),
  ]);

  res.json({
    waiting: waitingCount, freshFoodWaiting, receiving: receivingCount,
    slotsOccupied, slotsAvailable,
    // keep backward-compat keys for now so the frontend summary bar still works
    docksOccupied: slotsOccupied, docksAvailable: slotsAvailable,
    totalToday, completedToday, cancelledToday,
    noShowRisk, urgentFreshFood, registeredToday, expiredToday,
    totalRegisteredToday: dailyTotals.registered, totalCheckedInToday: dailyTotals.checkedIn,
  });
}));

// Explicit field lists for GET /api/dashboard/dispatch (see docs/api). Only what the dashboard,
// CSV export, filters and server-side insights read. Never `include` whole rows here.
const DISPATCH_UNIT_CONFIG_SELECT = {
  id: true, unit: true, displayName: true, shortName: true,
  icon: true, logoUrl: true, primaryColor: true, businessLocationId: true,
} as const;

const DISPATCH_ACTIVE_SELECT = {
  id: true,
  registrationCode: true,
  status: true,
  ticketNumber: true,
  vehiclePlate: true,
  vehicleType: true,
  goodsType: true,
  unitGoodsTypeId: true,
  receivingUnit: true,
  unitConfigId: true,
  assignedSlotId: true,
  vendorName: true,
  driverName: true,
  driverPhone: true,
  poNumber: true,
  requestedTime: true,
  checkinTime: true,
  calledTime: true,
  receivingStartTime: true,
  createdAt: true,
  unitConfig: { select: DISPATCH_UNIT_CONFIG_SELECT },
  assignedSlot: {
    select: {
      id: true,
      name: true,
      vehicleType: true,
      zone: { select: { id: true, code: true, name: true, unitConfigId: true, unitConfig: { select: DISPATCH_UNIT_CONFIG_SELECT } } },
    },
  },
} as const;

const DISPATCH_UPCOMING_SELECT = {
  id: true,
  registrationCode: true,
  status: true,
  ticketNumber: true,
  vehiclePlate: true,
  vehicleType: true,
  goodsType: true,
  unitGoodsTypeId: true,
  receivingUnit: true,
  unitConfigId: true,
  vendorName: true,
  requestedTime: true,
  createdAt: true,
} as const;

// GET /api/dashboard/dispatch
router.get('/dispatch', authenticate, enforceScope, requireRole('SUPERADMIN', 'ADMIN_LOC', 'ADMIN_OPE', 'RECEIVING'), asyncHandler(async (req: Request, res: Response) => {
  const units = await resolveDashboardUnits(req);
  const now = new Date();
  const { start: todayStart, end: tomorrowStart } = getVNDateRangeUtc(getVNDateKey(now));
  const oneHourLater = new Date(now.getTime() + 60 * 60 * 1000);

  const [allActive, allUpcoming, allSlots, goodsTypes] = await Promise.all([
    prisma.deliveryRegistration.findMany({
      where: scopedDeliveryWhere(units, {
        status: { in: [DeliveryStatus.WAITING, DeliveryStatus.CALLED, DeliveryStatus.RECEIVING, DeliveryStatus.AUTO_WAREHOUSE_RECEIVING] },
      }),
      select: DISPATCH_ACTIVE_SELECT,
      orderBy: [{ checkinTime: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    }),
    prisma.deliveryRegistration.findMany({
      where: scopedDeliveryWhere(units, {
        status: DeliveryStatus.REGISTERED,
        OR: [
          { requestedTime: { gte: todayStart, lt: tomorrowStart } },
          { createdAt: { gte: todayStart, lt: tomorrowStart }, requestedTime: null },
        ],
      }),
      select: DISPATCH_UPCOMING_SELECT,
      orderBy: [{ requestedTime: 'asc' }, { createdAt: 'asc' }],
    }),
    // Only what insights/recommendations need; the slot list itself is no longer returned.
    prisma.slot.findMany({
      where: scopedSlotWhere(units, { isActive: true }),
      select: { id: true, name: true, assignedUnit: true, vehicleType: true, status: true, acceptedGoods: true, goodsPriority: true, autoAssign: true, zone: { select: { unitConfigId: true } } },
    }).then((slots) => slots.sort(compareSlotsForDisplay)),
    prisma.unitGoodsType.findMany({
      where: { unitConfigId: { in: units.map(unit => unit.id) } },
      select: { id: true, name: true, unitConfigId: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }],
    }),
  ]);

  const businessLocationId = req.scope!.businessLocationId;
  const [callCounts, manualCallSlots] = await Promise.all([
    getCallHistoryCounts(allActive.map((delivery) => delivery.id)),
    businessLocationId && req.user?.role !== 'RECEIVING' && allActive.some((delivery) => delivery.status === DeliveryStatus.WAITING)
      ? findManualCallSlotsWithCapacity(businessLocationId)
      : [],
  ]);
  const freeSlotIds = new Set(manualCallSlots.map(slot => slot.id));
  const freeSlotVehicleTypes = new Set(manualCallSlots.map((slot) => slot.vehicleType));
  // "Mượn slot": a delivery of one unit called into a slot owned by another unit.
  // slotBorrow is set on every such row; the row is listed in its own unit's `active`
  // and, read-only, in the lending unit's `lentSlotRows`.
  const activeWithCallCounts = allActive.map((delivery) => {
    const slotUnitConfigId = delivery.assignedSlot?.zone.unitConfigId ?? null;
    const borrowed = !!(slotUnitConfigId && delivery.unitConfigId && slotUnitConfigId !== delivery.unitConfigId);
    return {
      ...delivery,
      callCount: callCounts.get(delivery.id) ?? 0,
      slotBorrow: borrowed
        ? { lenderUnitConfigId: slotUnitConfigId!, borrowerUnitConfigId: delivery.unitConfigId! }
        : null,
    };
  });
  // Own-unit rows repeat the tab's UnitConfig (`[unit].unitConfig`) on every row (~22% of the payload
  // at 300 rows). Only borrowed-slot rows need their own unitConfig / slot-owner unitConfig, because
  // there the delivery's unit and the slot's unit differ from each other.
  const compactOwnRow = (delivery: (typeof activeWithCallCounts)[number]) => {
    if (delivery.slotBorrow) return delivery;
    const { unitConfig: _unitConfig, assignedSlot, ...rest } = delivery;
    void _unitConfig;
    if (!assignedSlot) return { ...rest, assignedSlot };
    const { unitConfig: _zoneUnitConfig, ...zone } = assignedSlot.zone;
    void _zoneUnitConfig;
    return { ...rest, assignedSlot: { ...assignedSlot, zone } };
  };
  // Units the requester may operate/see in full on this dashboard.
  const visibleUnitIds = new Set(units.map((unit) => unit.id));
  const toLentSlotRow = (delivery: (typeof activeWithCallCounts)[number]) => (
    delivery.unitConfigId && visibleUnitIds.has(delivery.unitConfigId)
      ? { ...delivery, isLentSlotRow: true, detailRestricted: false }
      // No permission on the borrowing unit: only what is needed to see that the slot is taken
      // (plate, ticket, unit, slot, status, times) — no driver/vendor/PO/note.
      : { ...toPublicDelivery(delivery), slotBorrow: delivery.slotBorrow, isLentSlotRow: true, detailRestricted: true }
  );

  const result: Record<string, unknown> = {};

  for (const unitConfig of units) {
    const unit = unitConfig.unit;
    const active   = activeWithCallCounts.filter((d) => d.unitConfigId === unitConfig.id);
    // Other units' deliveries currently occupying this unit's slots. Kept out of `active`
    // so tab badges, stats, alerts and AI recommendations only count the unit's own deliveries.
    const lentSlotRows = activeWithCallCounts
      .filter((d) => d.slotBorrow?.lenderUnitConfigId === unitConfig.id)
      .map(toLentSlotRow);
    const upcoming = allUpcoming.filter((d) => d.unitConfigId === unitConfig.id);
    const slots    = allSlots.filter((s) => s.assignedUnit === unit);

    const availableSlots = slots.filter((s) => s.status === 'AVAILABLE');
    const waiting  = active.filter((d) => d.status === DeliveryStatus.WAITING);
    const turns = borrowTurnIds(waiting.filter(d => d.receivingUnit === unit),
      slots.filter(slot => slot.zone.unitConfigId === unitConfig.id && !isManualSlotStatus(slot.status)), freeSlotIds);
    const called   = active.filter((d) => d.status === DeliveryStatus.CALLED);
    const receiving = active.filter((d) =>
      d.status === DeliveryStatus.RECEIVING || d.status === DeliveryStatus.AUTO_WAREHOUSE_RECEIVING,
    );

    const waitMins = waiting.filter((d) => d.checkinTime).map(
      (d) => (now.getTime() - d.checkinTime!.getTime()) / 60000,
    );
    const avgWaitMinutes = waitMins.length > 0
      ? Math.round(waitMins.reduce((a, b) => a + b, 0) / waitMins.length)
      : null;

    // ── Alerts ──────────────────────────────────────────────────────────────
    const alerts: { level: string; message: string; deliveryId?: string }[] = [];

    for (const d of waiting) {
      if (!d.checkinTime) continue;
      const waitMin = (now.getTime() - d.checkinTime.getTime()) / 60000;
      if (d.goodsType === GoodsType.FRESH_FOOD) {
        if (waitMin >= 30) alerts.push({ level: 'critical', message: `${d.vehiclePlate} tươi sống chờ ${Math.round(waitMin)} phút — GỌI NGAY`, deliveryId: d.id });
        else if (waitMin >= 20) alerts.push({ level: 'warning', message: `${d.vehiclePlate} tươi sống chờ ${Math.round(waitMin)} phút`, deliveryId: d.id });
      }
      if (waitMin > 45 && d.goodsType !== GoodsType.FRESH_FOOD) {
        alerts.push({ level: 'warning', message: `${d.vehiclePlate} chờ ${Math.round(waitMin)} phút (hàng thường)`, deliveryId: d.id });
      }
    }

    for (const d of called) {
      if (!d.calledTime) continue;
      const calledMin = (now.getTime() - d.calledTime.getTime()) / 60000;
      if (calledMin >= 15) {
        alerts.push({
          level: 'warning',
          message: `Chưa vào: ${d.vehiclePlate} gọi vào ${d.assignedSlot?.name ?? '?'} chưa vào slot (${Math.round(calledMin)} phút)`,
          deliveryId: d.id,
        });
      }
    }

    // ── Recommendations ──────────────────────────────────────────────────────
    const recommendations: { kind?: string; message: string; deliveryId?: string; slotId?: string }[] = [];

    if (waiting.length > 0) {
      // Fresh food takes priority — pick first FRESH_FOOD if any, else first in queue
      const topVehicle = waiting.find((d) => d.goodsType === GoodsType.FRESH_FOOD) ?? waiting[0];
      const matchSlot  = availableSlots.find((s) => s.vehicleType === topVehicle.vehicleType);
      const bestSlot   = matchSlot ?? availableSlots[0];

      if (bestSlot) {
        const match = bestSlot.vehicleType === topVehicle.vehicleType ? 'Cùng loại xe' : 'Khác loại xe';
        const waitStr = topVehicle.checkinTime
          ? `chờ ${Math.round((now.getTime() - topVehicle.checkinTime.getTime()) / 60000)} phút`
          : '';
        recommendations.push({
          message: `Gọi ngay: ${topVehicle.vehiclePlate}${waitStr ? ' (' + waitStr + ')' : ''} → ${bestSlot.name} [${match}]`,
          deliveryId: topVehicle.id,
          slotId: bestSlot.id,
        });

        if (waiting.length > 1 && availableSlots.length > 1) {
          const remaining = waiting.filter((d) => d.id !== topVehicle.id);
          const next = remaining.find((d) => d.goodsType === GoodsType.FRESH_FOOD) ?? remaining[0];
          if (next) {
            const nextSlot = availableSlots
              .filter((s) => s.id !== bestSlot.id)
              .find((s) => s.vehicleType === next.vehicleType)
              ?? availableSlots.find((s) => s.id !== bestSlot.id);
            if (nextSlot) {
              recommendations.push({
                message: `💡 Tiếp theo: ${next.vehiclePlate} → ${nextSlot.name}`,
                deliveryId: next.id,
                slotId: nextSlot.id,
              });
            }
          }
        }
      } else {
        recommendations.push({ kind: 'no-available-slot', message: `${waiting.length} xe chờ — không còn slot trống. Ưu tiên hoàn tất nhận hàng.` });
      }
    }

    const truckWaiting  = waiting.filter((d) => d.vehicleType === VehicleType.TRUCK).length;
    const mbWaiting     = waiting.filter((d) => d.vehicleType === VehicleType.MOTORBIKE).length;
    const truckSlotsAvail = availableSlots.filter((s) => s.vehicleType === VehicleType.TRUCK).length;
    const mbSlotsAvail    = availableSlots.filter((s) => s.vehicleType === VehicleType.MOTORBIKE).length;

    if (truckWaiting > truckSlotsAvail && mbSlotsAvail > 0) {
      recommendations.push({ kind: 'truck-slot-shortage', message: `Khu vực nhận hàng xe tải đầy (${truckSlotsAvail} trống), có ${mbSlotsAvail} khu vực nhận hàng xe máy còn trống` });
    }

    const nextHourVehicles = upcoming.filter((d) => d.requestedTime && new Date(d.requestedTime) <= oneHourLater);
    if (nextHourVehicles.length > 0) {
      const firstTime = nextHourVehicles[0].requestedTime!;
      const hh = firstTime.getHours().toString().padStart(2, '0');
      const mm = firstTime.getMinutes().toString().padStart(2, '0');
      const truckCount = nextHourVehicles.filter((d) => d.vehicleType === VehicleType.TRUCK).length;
      const mbCount    = nextHourVehicles.filter((d) => d.vehicleType === VehicleType.MOTORBIKE).length;
      recommendations.push({
        kind: 'next-hour-forecast',
        message: `Dự báo 1h tới: ${nextHourVehicles.length} xe đến (${truckCount} xe tải + ${mbCount} xe máy), khu vực nhận hàng đầu ${hh}:${mm}`,
      });
    }

    result[unit] = {
      unitConfig,
      goodsTypes: goodsTypes.filter(type => type.unitConfigId === unitConfig.id).map(({ id, name }) => ({ id, name })),
      active: active.map((delivery) => {
        const row = compactOwnRow(delivery);
        if (delivery.status !== DeliveryStatus.WAITING || req.user?.role === 'RECEIVING') return row;
        return { ...row, hasManualCallSlot: freeSlotVehicleTypes.has(delivery.vehicleType), isBorrowTurn: turns.has(delivery.id) };
      }),
      lentSlotRows,
      upcoming,
      insights: {
        alerts,
        recommendations,
        stats: {
          registered: upcoming.length,
          waiting: waiting.length,
          called: called.length,
          receiving: receiving.length,
          trucksWaiting: truckWaiting,
          motorbikesWaiting: mbWaiting,
          slotsTotal: slots.length,
          slotsAvailable: availableSlots.length,
          truckSlotsAvailable: truckSlotsAvail,
          mbSlotsAvailable: mbSlotsAvail,
          // backward-compat aliases
          docksTotal: slots.length,
          docksAvailable: availableSlots.length,
          truckDocksAvailable: truckSlotsAvail,
          mbDocksAvailable: mbSlotsAvail,
          avgWaitMinutes,
        },
        nextHour: { count: nextHourVehicles.length, firstSlot: nextHourVehicles[0]?.requestedTime ?? null },
      },
    };
  }

  res.json(result);
}));

// POST /api/dashboard/expire-stale  — manual trigger (admin)
router.post('/expire-stale', authenticate, enforceScope, requireRole('SUPERADMIN', 'ADMIN_LOC', 'ADMIN_OPE'), asyncHandler(async (req: Request, res: Response) => {
  const unitConfigIds = req.user && roleHasUnitOperationScope(req.user.role)
    ? req.user.operationUnits
        .filter((unit) => unit.isActive && unit.businessLocationId === req.scope?.businessLocationId)
        .map((unit) => unit.id)
    : undefined;
  const result = await closeDailyDeliveries({
    trigger: SchedulerJobTrigger.MANUAL,
    businessLocationId: req.scope?.businessLocationId,
    unitConfigIds,
  });
  res.json({
    ...result,
    total: result.processed,
    message: result.processed > 0
      ? `Đã xử lý ${result.succeeded}/${result.processed} lượt vào lịch sử`
      : 'Không có bản ghi nào cần xử lý',
  });
}));

export default router;
