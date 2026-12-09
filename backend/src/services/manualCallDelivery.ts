import { BORROW_TURN_MESSAGE, isBorrowTurn } from './borrowPriority';
import { ReceivingUnit, type ReceivingUnit as ReceivingUnitCode } from '../domain/unitCodes';
import { DeliveryRegistration, DeliveryHistoryEventType, DeliveryStatus, Prisma, Slot, type VehicleType } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { ACTIVE_SLOT_DELIVERY_STATUSES, MANUAL_SLOT_STATUSES, isManualSlotStatus, reconcileSlotState } from './slotState';
import { recordDeliveryEvent } from '../modules/history/historyService';
import type { HistoryActor } from '../modules/history/types';

const CALLABLE_STATUSES: DeliveryStatus[] = [
  DeliveryStatus.WAITING,
  DeliveryStatus.CALLED,
];

export async function findManualCallSlotsWithCapacity(businessLocationId: string, vehicleType?: VehicleType) {
  const slots = await prisma.slot.findMany({
    where: {
      isActive: true,
      status: { notIn: MANUAL_SLOT_STATUSES },
      ...(vehicleType ? { vehicleType } : {}),
      zone: { unitConfig: { businessLocationId, isActive: true } },
    },
    select: {
      id: true,
      name: true,
      assignedUnit: true,
      vehicleType: true,
      maxCapacity: true,
      zone: {
        select: {
          id: true, code: true, name: true,
          unitConfig: {
            select: {
              id: true, unit: true, displayName: true, shortName: true,
              icon: true, logoUrl: true, primaryColor: true, businessLocationId: true,
            },
          },
        },
      },
      _count: { select: { deliveries: { where: { status: { in: ACTIVE_SLOT_DELIVERY_STATUSES } } } } },
    },
  });

  return slots.filter((slot) => slot._count.deliveries < slot.maxCapacity);
}

type ManualCallDelivery = DeliveryRegistration & {
  assignedSlot: Slot | null;
};

type ManualCallSuccess = {
  outcome: 'called' | 'recalled' | 'already_called';
  delivery: ManualCallDelivery;
  slot: Slot;
  message: string;
  historyEventCreated: boolean;
  notificationOccurredAt: Date;
  activeCount: number;
};

type ManualCallFailure = {
  outcome: 'delivery_not_found' | 'slot_not_found' | 'invalid_status' | 'slot_unavailable' | 'slot_mismatch' | 'slot_full';
  delivery?: ManualCallDelivery;
  slot?: Slot;
  message: string;
};

export type ManualCallResult = ManualCallSuccess | ManualCallFailure;

function isManualCallSuccess(result: ManualCallResult): result is ManualCallSuccess {
  return result.outcome === 'called' || result.outcome === 'recalled' || result.outcome === 'already_called';
}

async function getDeliveryHomeLocationId(
  tx: Prisma.TransactionClient,
  delivery: DeliveryRegistration,
): Promise<string | null> {
  if (delivery.unitConfigId) {
    const unitConfig = await tx.unitConfig.findUnique({
      where: { id: delivery.unitConfigId },
      select: { businessLocationId: true },
    });
    if (unitConfig) return unitConfig.businessLocationId;
  }

  if (delivery.assignedSlotId) {
    const slot = await tx.slot.findUnique({
      where: { id: delivery.assignedSlotId },
      select: { zone: { select: { unitConfig: { select: { businessLocationId: true } } } } },
    });
    if (slot?.zone.unitConfig.businessLocationId) return slot.zone.unitConfig.businessLocationId;
  }

  return null;
}

function crossUnitEventMetadata(delivery: DeliveryRegistration, slot: Slot): Prisma.InputJsonValue | undefined {
  if (slot.assignedUnit === delivery.receivingUnit) return undefined;
  return {
    crossUnitSlot: true,
    deliveryReceivingUnit: delivery.receivingUnit,
    slotAssignedUnit: slot.assignedUnit,
  };
}

async function refreshDelivery(tx: Prisma.TransactionClient, deliveryId: string): Promise<ManualCallDelivery | null> {
  return tx.deliveryRegistration.findUnique({
    where: { id: deliveryId },
    include: { assignedSlot: true },
  });
}

async function releaseOldSlot(tx: Prisma.TransactionClient, delivery: DeliveryRegistration, targetSlotId: string): Promise<void> {
  if (!delivery.assignedSlotId || delivery.assignedSlotId === targetSlotId) return;
  await reconcileSlotState(tx, delivery.assignedSlotId);
}

export async function manualCallDelivery(args: {
  deliveryId: string;
  slotId: string;
  calledByUserId: string;
  recallOnly?: boolean;
  waitingOnly?: boolean;
  actor?: HistoryActor;
}): Promise<ManualCallResult> {
  return prisma.$transaction(async (tx) => {
    const lockedDelivery = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT "id" FROM "delivery_registrations" WHERE "id" = ${args.deliveryId} FOR UPDATE
    `);
    if (lockedDelivery.length === 0) {
      return { outcome: 'delivery_not_found', message: 'Not found' };
    }

    const delivery = await refreshDelivery(tx, args.deliveryId);
    if (!delivery) {
      return { outcome: 'delivery_not_found', message: 'Not found' };
    }

    if (args.waitingOnly && delivery.status !== DeliveryStatus.WAITING) {
      return { outcome: 'invalid_status', delivery, message: 'Xe không còn trong hàng chờ.' };
    }
    if (args.recallOnly && (delivery.status !== DeliveryStatus.CALLED || delivery.assignedSlotId !== args.slotId)) {
      return { outcome: 'invalid_status', delivery, message: 'Nhân viên nhận hàng chỉ được gọi lại xe đang được gọi vào slot hiện tại.' };
    }

    if (!CALLABLE_STATUSES.includes(delivery.status)) {
      return {
        outcome: 'invalid_status',
        delivery,
        message: `Cannot call delivery in current status (${delivery.status})`,
      };
    }

    const lockedSlot = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT "id" FROM "slots" WHERE "id" = ${args.slotId} FOR UPDATE
    `);
    if (lockedSlot.length === 0) {
      return { outcome: 'slot_not_found', delivery, message: 'Slot not found' };
    }

    const slot = await tx.slot.findUnique({
      where: { id: args.slotId },
      include: { zone: { select: { unitConfig: { select: { unit: true, businessLocationId: true } } } } },
    });
    if (!slot) {
      return { outcome: 'slot_not_found', delivery, message: 'Slot not found' };
    }

    if (!slot.isActive || isManualSlotStatus(slot.status)) {
      return {
        outcome: 'slot_unavailable',
        delivery,
        slot,
        message: `Slot ${slot.name} không sẵn sàng để gọi xe.`,
      };
    }

    const deliveryLocationId = await getDeliveryHomeLocationId(tx, delivery);
    if (!deliveryLocationId || slot.zone.unitConfig.businessLocationId !== deliveryLocationId) {
      return {
        outcome: 'slot_mismatch',
        delivery,
        slot,
        message: `Slot ${slot.name} không thuộc cùng khu vực vận hành.`,
      };
    }
    const activeInTarget = await tx.deliveryRegistration.count({
      where: {
        assignedSlotId: slot.id,
        id: { not: delivery.id },
        status: { in: ACTIVE_SLOT_DELIVERY_STATUSES },
      },
    });

    if (delivery.status === DeliveryStatus.CALLED && delivery.assignedSlotId === slot.id) {
      const recalledAt = new Date();
      const message = `Mời xe ${delivery.vehiclePlate} vào ${slot.name}`;
      await recordDeliveryEvent(delivery, {
        ...(args.actor ?? {}),
        eventType: DeliveryHistoryEventType.RECALLED,
        fromStatus: delivery.status,
        toStatus: delivery.status,
        occurredAt: recalledAt,
        message,
        slot,
        metadata: crossUnitEventMetadata(delivery, slot),
      }, tx);
      await tx.slot.update({
        where: { id: slot.id },
        data: { lastUsedAt: recalledAt },
      });
      const activeCount = await tx.deliveryRegistration.count({
        where: {
          assignedSlotId: slot.id,
          status: { in: ACTIVE_SLOT_DELIVERY_STATUSES },
        },
      });
      return {
        outcome: 'recalled',
        delivery,
        slot,
        message,
        historyEventCreated: true,
        notificationOccurredAt: recalledAt,
        activeCount,
      };
    }

    if (activeInTarget >= slot.maxCapacity) {
      return {
        outcome: 'slot_full',
        delivery,
        slot,
        message: `Slot ${slot.name} đã đủ sức chứa.`,
      };
    }

    if (delivery.status === DeliveryStatus.WAITING && !await isBorrowTurn(tx, delivery)) {
      return { outcome: 'invalid_status', delivery, message: BORROW_TURN_MESSAGE };
    }

    await releaseOldSlot(tx, delivery, slot.id);

    const calledTime = new Date();
    const message = `Mời xe ${delivery.vehiclePlate} vào ${slot.name}`;
    const eventType = delivery.status === DeliveryStatus.CALLED
      ? DeliveryHistoryEventType.REASSIGNED_SLOT
      : DeliveryHistoryEventType.MANUAL_CALLED;
    const updated = await tx.deliveryRegistration.update({
      where: { id: delivery.id },
      data: { status: DeliveryStatus.CALLED, calledTime, assignedSlotId: slot.id },
      include: { assignedSlot: true },
    });

    const activeCount = activeInTarget + 1;
    await recordDeliveryEvent(updated, {
      ...(args.actor ?? {}),
      eventType,
      fromStatus: delivery.status,
      toStatus: updated.status,
      occurredAt: calledTime,
      message,
      slot,
      metadata: crossUnitEventMetadata(delivery, slot),
    }, tx);

    await tx.slot.update({
      where: { id: slot.id },
      data: { lastUsedAt: calledTime },
    });
    await reconcileSlotState(tx, slot.id);

    return {
      outcome: 'called',
      delivery: updated,
      slot,
      message,
      historyEventCreated: true,
      notificationOccurredAt: calledTime,
      activeCount,
    };
  });
}

export function manualCallResultIsSuccess(result: ManualCallResult): result is ManualCallSuccess {
  return isManualCallSuccess(result);
}
