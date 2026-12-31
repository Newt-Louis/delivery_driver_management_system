import { randomUUID } from 'node:crypto';
import { getRateLimitRedis } from '../services/rateLimitRedis';
import { ReceivingUnit, type ReceivingUnit as ReceivingUnitCode } from '../domain/unitCodes';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import {
  DeliveryHistoryEventType, DeliveryStatus, GoodsType, Prisma, SlotStatus, VehicleType } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { checkInDelivery } from '../services/checkInDelivery';
import { manualCallDelivery, manualCallResultIsSuccess } from '../services/manualCallDelivery';
import { completeDelivery } from '../services/deliveryLifecycle';
import { triggerAutoAssign } from '../services/autoAssign';
import { getRedis } from '../services/redis';
import { createAuthSession } from '../services/authSession';
import { getVNDateKey } from '../lib/dateVN';
import { getIO, initSocket } from '../socket';
import deliveryRoutes from '../routes/deliveries';
import trackRoutes from '../routes/track';
import pushRoutes from '../routes/push';
import { autoCancelCalledNoShowDeliveries, closeDailyDeliveries } from '../modules/scheduler/deliveryJobs';
import { reconcileSlots } from '../modules/slots/slotService';
import { getVehicleAvailability } from '../modules/units/unitService';
import { checkInLookup, registerDelivery } from '../modules/deliveries/deliveryService';
import { findSupersededRegistration } from '../modules/registrationHistory/registrationHistoryRepository';
import type { AuthUser } from '../middleware/auth';

let redisForTests: Awaited<ReturnType<typeof getRedis>> | undefined;
const server = createServer();
initSocket(server);

after(async () => {
  getIO().close();
  const limiter = getRateLimitRedis();
  if (limiter.isOpen) await limiter.disconnect();
  await prisma.$disconnect();
  if (redisForTests?.isOpen) await redisForTests.quit();
});

let counter = 0;

const ACTIVE_REGISTRATION_STATUSES: DeliveryStatus[] = [
  DeliveryStatus.REGISTERED,
  DeliveryStatus.WAITING,
  DeliveryStatus.CALLED,
  DeliveryStatus.RECEIVING,
];
type TestScope = {
  prefix: string;
  businessLocationId: string;
  unitConfigId: string;
  zoneId: string;
};

type TicketSequenceSnapshot = {
  ticketDate: string;
  receivingUnit: ReceivingUnitCode;
  vehicleType: VehicleType;
  nextNumber: number | null;
};

function nextPrefix(label: string): string {
  counter++;
  return `CT${Date.now().toString(36).toUpperCase()}${counter}${label}`.replace(/[^A-Z0-9]/g, '');
}

async function cleanupPrefix(prefix: string): Promise<void> {
  const [deliveries, slots, zones, unitConfigs, locations, users] = await Promise.all([
    prisma.deliveryRegistration.findMany({
      where: {
        OR: [
          { registrationCode: { startsWith: prefix } },
          { vehiclePlate: { startsWith: prefix } },
          { note: prefix },
        ],
      },
      select: { id: true },
    }),
    prisma.slot.findMany({
      where: { code: { startsWith: prefix } },
      select: { id: true },
    }),
    prisma.zone.findMany({
      where: { code: { startsWith: prefix } },
      select: { id: true },
    }),
    prisma.unitConfig.findMany({
      where: { businessLocation: { code: { startsWith: prefix } } },
      select: { id: true },
    }),
    prisma.businessLocation.findMany({
      where: { code: { startsWith: prefix } },
      select: { id: true },
    }),
    prisma.user.findMany({
      where: { email: { startsWith: `${prefix.toLowerCase()}-` } },
      select: { id: true },
    }),
  ]);

  const deliveryIds = deliveries.map((row) => row.id);
  const slotIds = slots.map((row) => row.id);
  const zoneIds = zones.map((row) => row.id);
  const unitConfigIds = unitConfigs.map((row) => row.id);
  const locationIds = locations.map((row) => row.id);
  const userIds = users.map((row) => row.id);
  const auditOr: Prisma.AuditLogWhereInput[] = [
    ...(deliveryIds.length ? [{ targetId: { in: deliveryIds } }] : []),
    ...(slotIds.length ? [{ targetId: { in: slotIds } }] : []),
    ...(userIds.length ? [{ actorId: { in: userIds } }] : []),
    ...(locationIds.length ? [{ businessLocationId: { in: locationIds } }] : []),
    ...(unitConfigIds.length ? [{ unitConfigId: { in: unitConfigIds } }] : []),
  ];

  await prisma.$transaction([
    ...(auditOr.length ? [prisma.auditLog.deleteMany({ where: { OR: auditOr } })] : []),
    ...(deliveryIds.length ? [prisma.deliveryHistoryEvent.deleteMany({ where: { originalDeliveryId: { in: deliveryIds } } })] : []),
    ...(deliveryIds.length ? [prisma.deliveryHistory.deleteMany({ where: { originalDeliveryId: { in: deliveryIds } } })] : []),
    ...(deliveryIds.length ? [prisma.deliveryRegistration.deleteMany({ where: { id: { in: deliveryIds } } })] : []),
    ...(locationIds.length ? [prisma.registrationHistory.deleteMany({ where: { businessLocationId: { in: locationIds } } })] : []),
    ...(slotIds.length ? [prisma.slot.deleteMany({ where: { id: { in: slotIds } } })] : []),
    ...(zoneIds.length ? [prisma.zone.deleteMany({ where: { id: { in: zoneIds } } })] : []),
    ...(unitConfigIds.length ? [prisma.deliveryTimeWindow.deleteMany({ where: { unitConfigId: { in: unitConfigIds } } })] : []),
    ...(unitConfigIds.length ? [prisma.priorityVendor.deleteMany({ where: { unitConfigId: { in: unitConfigIds } } })] : []),
    ...(unitConfigIds.length ? [prisma.unitGoodsType.deleteMany({ where: { unitConfigId: { in: unitConfigIds } } })] : []),
    ...(unitConfigIds.length ? [prisma.unitConfig.deleteMany({ where: { id: { in: unitConfigIds } } })] : []),
    ...(userIds.length ? [prisma.user.deleteMany({ where: { id: { in: userIds } } })] : []),
    ...(locationIds.length ? [prisma.businessLocation.deleteMany({ where: { id: { in: locationIds } } })] : []),
  ]);
}

async function withScope<T>(
  label: string,
  unit: ReceivingUnitCode,
  fn: (scope: TestScope) => Promise<T>,
): Promise<T> {
  const prefix = nextPrefix(label);
  await cleanupPrefix(prefix);
  const location = await prisma.businessLocation.create({
    data: {
      code: prefix,
      locationName: `Concurrency ${prefix}`,
    },
  });
  const unitConfig = await prisma.unitConfig.create({
    data: {
      businessLocationId: location.id,
      unit,
      displayName: `Concurrency ${unit}`,
      shortName: unit,
    },
  });
  const zone = await prisma.zone.create({
    data: {
      code: `${prefix}Z`,
      name: `Zone ${prefix}`,
      unitConfigId: unitConfig.id,
    },
  });

  try {
    return await fn({
      prefix,
      businessLocationId: location.id,
      unitConfigId: unitConfig.id,
      zoneId: zone.id,
    });
  } finally {
    await cleanupPrefix(prefix);
  }
}

async function createSlot(
  scope: TestScope,
  options: {
    suffix: string;
    unit?: ReceivingUnitCode;
    vehicleType?: VehicleType;
    maxCapacity?: number;
    acceptedGoods?: GoodsType[];
    goodsPriority?: GoodsType[];
    autoAssign?: boolean;
  },
) {
  return prisma.slot.create({
    data: {
      code: `${scope.prefix}${options.suffix}`,
      name: `Slot ${options.suffix}`,
      zoneId: scope.zoneId,
      assignedUnit: options.unit ?? ReceivingUnit.EMART,
      vehicleType: options.vehicleType ?? VehicleType.TRUCK,
      maxCapacity: options.maxCapacity ?? 1,
      acceptedGoods: options.acceptedGoods ?? [],
      goodsPriority: options.goodsPriority ?? [],
      status: SlotStatus.AVAILABLE,
      isActive: true,
      autoAssign: options.autoAssign ?? true,
    },
  });
}

async function createDelivery(
  scope: TestScope,
  index: number,
  options: {
    status?: DeliveryStatus;
    unit?: ReceivingUnitCode;
    vehicleType?: VehicleType;
    goodsType?: GoodsType;
    assignedSlotId?: string | null;
    checkinTime?: Date | null;
    calledTime?: Date | null;
    requestedTime?: Date | null;
    poNumber?: string | null;
  } = {},
) {
  return prisma.deliveryRegistration.create({
    data: {
      registrationCode: `${scope.prefix}D${String(index).padStart(3, '0')}`,
      vendorName: `Vendor ${scope.prefix}`,
      driverName: `Driver ${index}`,
      driverPhone: `090${String(index).padStart(7, '0')}`,
      vehiclePlate: `${scope.prefix}${String(index).padStart(3, '0')}`,
      receivingUnit: options.unit ?? ReceivingUnit.EMART,
      unitConfigId: scope.unitConfigId,
      vehicleType: options.vehicleType ?? VehicleType.TRUCK,
      goodsType: options.goodsType ?? GoodsType.GENERAL_GOODS,
      poNumber: options.poNumber ?? null,
      requestedTime: options.requestedTime ?? new Date(),
      checkinTime: options.checkinTime ?? null,
      calledTime: options.calledTime ?? null,
      status: options.status ?? DeliveryStatus.REGISTERED,
      assignedSlotId: options.assignedSlotId ?? null,
      note: scope.prefix,
    },
  });
}

async function createCallEvent(scope: TestScope, delivery: Awaited<ReturnType<typeof createDelivery>>, slotId: string, occurredAt: Date) {
  const slot = await prisma.slot.findUniqueOrThrow({ where: { id: slotId } });
  return prisma.deliveryHistoryEvent.create({
    data: {
      deliveryRegistrationId: delivery.id,
      originalDeliveryId: delivery.id,
      registrationCode: delivery.registrationCode,
      businessLocationId: scope.businessLocationId,
      unitConfigId: scope.unitConfigId,
      eventType: DeliveryHistoryEventType.MANUAL_CALLED,
      fromStatus: DeliveryStatus.WAITING,
      toStatus: DeliveryStatus.CALLED,
      occurredAt,
      slotId: slot.id,
      slotCode: slot.code,
      slotName: slot.name,
      message: 'Manual call test',
    },
  });
}

async function createAdminUser(scope: TestScope) {
  return prisma.user.create({
    data: {
      name: `Admin ${scope.prefix}`,
      email: `${scope.prefix.toLowerCase()}-admin@test.local`,
      passwordHash: 'test',
      role: 'ADMIN_LOC',
      unit: ReceivingUnit.EMART,
      businessLocationId: scope.businessLocationId,
    },
  });
}

async function captureTicketSequence(
  receivingUnit: ReceivingUnitCode,
  vehicleType: VehicleType,
): Promise<TicketSequenceSnapshot> {
  const ticketDate = getVNDateKey(new Date());
  const existing = await prisma.ticketSequence.findUnique({
    where: {
      ticketDate_receivingUnit_vehicleType: {
        ticketDate,
        receivingUnit,
        vehicleType,
      },
    },
    select: { nextNumber: true },
  });
  return {
    ticketDate,
    receivingUnit,
    vehicleType,
    nextNumber: existing?.nextNumber ?? null,
  };
}

async function restoreTicketSequence(snapshot: TicketSequenceSnapshot): Promise<void> {
  const where = {
    ticketDate_receivingUnit_vehicleType: {
      ticketDate: snapshot.ticketDate,
      receivingUnit: snapshot.receivingUnit,
      vehicleType: snapshot.vehicleType,
    },
  };
  if (snapshot.nextNumber === null) {
    await prisma.ticketSequence.deleteMany({
      where: {
        ticketDate: snapshot.ticketDate,
        receivingUnit: snapshot.receivingUnit,
        vehicleType: snapshot.vehicleType,
      },
    });
    return;
  }
  await prisma.ticketSequence.upsert({
    where,
    create: {
      ticketDate: snapshot.ticketDate,
      receivingUnit: snapshot.receivingUnit,
      vehicleType: snapshot.vehicleType,
      nextNumber: snapshot.nextNumber,
    },
    update: { nextNumber: snapshot.nextNumber },
  });
}

function localDateTimeAfterDays(days: number, hour: number, minute: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(hour, minute, 0, 0);
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mi = String(date.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}:00`;
}
async function withDriverServer<T>(fn: (baseUrl: string) => Promise<T>): Promise<T> {
  const limiter = getRateLimitRedis();
  if (!limiter.isReady) await new Promise<void>(resolve => limiter.once('ready', resolve));
  const app = express();
  app.use(express.json());
  app.use('/api/deliveries', deliveryRoutes);
  app.use('/api/track', trackRoutes);
  app.use('/api/push', pushRoutes);
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  });

  const httpServer = createServer(app);
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address() as AddressInfo;
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve, reject) => {
      httpServer.close((err) => (err ? reject(err) : resolve()));
    });
  }
}
async function skipAutoAssignIfForeignWaiting(
  t: { skip: (message?: string) => void },
  prefix: string,
  unit: ReceivingUnitCode,
  vehicleType: VehicleType,
): Promise<boolean> {
  const foreignWaiting = await prisma.deliveryRegistration.count({
    where: {
      receivingUnit: unit,
      vehicleType,
      status: DeliveryStatus.WAITING,
      registrationCode: { not: { startsWith: prefix } },
    },
  });
  if (foreignWaiting > 0) {
    t.skip(
      `Skipped auto-assign isolation check because ${foreignWaiting} non-test ${unit}/${vehicleType} WAITING deliveries exist.`,
    );
    return true;
  }
  return false;
}

test('plate lookup exposes only a summary and phone verification authorizes exactly one trip', async () => {
  await withDriverServer(async base => withScope('TRACK', ReceivingUnit.EMART, async scope => {
    const trip = await createDelivery(scope, 1);
    const other = await createDelivery(scope, 2);
    const url = `${base}/api/track/${trip.registrationCode}`;
    const lookup = await fetch(`${base}/api/track/search?plate=${trip.vehiclePlate}`);
    assert.deepEqual(await lookup.json(), { registrationCode: trip.registrationCode });
    const summary = await fetch(url);
    assert.deepEqual(await summary.json(), { registrationCode: trip.registrationCode, vehiclePlate: trip.vehiclePlate });
    assert.equal(summary.headers.get('cache-control'), 'no-store');
    assert.equal((await fetch(`${url}/details`)).status, 403);
    const verify = (phone: string, cookie: string) => fetch(`${url}/verify-phone`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify({ phone }),
    });
    const wrongDevice = `dqm_public_device=${randomUUID()}`;
    for (let i = 0; i < 5; i++) assert.equal((await verify('0999999999', wrongDevice)).status, 403);
    const blocked = await verify(trip.driverPhone, wrongDevice);
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) > 0);
    const verified = await verify('+84' + trip.driverPhone.slice(1), `dqm_public_device=${randomUUID()}`);
    assert.equal(verified.status, 200);
    const { token } = await verified.json() as { token: string };
    const headers = { 'X-Track-Access': token };
    const details = await fetch(`${url}/details`, { headers });
    assert.equal(details.status, 200);
    assert.equal((await details.json() as { driverName: string }).driverName, trip.driverName);
    assert.equal((await fetch(`${base}/api/track/${other.registrationCode}/details`, { headers })).status, 403);
    const push = await fetch(`${base}/api/push/subscribe`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        deliveryCode: trip.registrationCode, subscription: { endpoint: 'https://example.invalid/sub', keys: { p256dh: 'test', auth: 'test' } },
      }),
    });
    assert.equal(push.status, 403);
  }));
});

test('retries share a receipt while a new confirmation supersedes the previous code', async () => {
  await withScope('RETRY', ReceivingUnit.EMART, async scope => {
    const staff = await createAdminUser(scope);
    const actor: AuthUser = { ...staff, role: 'SUPERADMIN', operationUnits: [], manageableUnits: [], unitPermissions: [], capabilities: [] };
    const payload = { businessLocationId: scope.businessLocationId, unitConfigId: scope.unitConfigId,
      vehiclePlate: '99Z12346', vehicleType: VehicleType.TRUCK, receivingUnit: 'EMART',
      vendorName: 'Supplier', driverName: 'Driver', driverPhone: '0900000000', goodsType: GoodsType.GENERAL_GOODS, poNumber: 'RETRY' };
    const key = randomUUID();
    const submit = (attempt: string) => registerDelivery(payload, {}, actor, attempt);
    const [one, two] = await Promise.all([submit(key), submit(key)]);
    assert.equal(one.registrationCode, two.registrationCode);
    assert.equal((await submit(key)).registrationCode, one.registrationCode);
    assert.equal(await prisma.registrationHistory.count({ where: { businessLocationId: scope.businessLocationId } }), 1);
    assert.equal(await prisma.deliveryHistoryEvent.count({ where: { registrationCode: one.registrationCode } }), 1);
    await assert.rejects(registerDelivery({ ...payload, driverName: 'Edited' }, {}, actor, key), { code: 'RegistrationRequestChanged' });
    assert.notEqual((await submit(randomUUID())).registrationCode, one.registrationCode);
    await assert.rejects(submit(key), { code: 'RegistrationNoLongerActive' });
    await prisma.registrationReceipt.deleteMany({ where: { registrationCode: { in: (await prisma.registrationHistory.findMany({
      where: { businessLocationId: scope.businessLocationId }, select: { registrationCode: true },
    })).map(row => row.registrationCode) } } });
  });
});

test('concurrent registrations keep one operational row per plate and record every attempt', async () => {
  await withDriverServer(async (baseUrl) => {
    await withScope('REGPLATE', ReceivingUnit.EMART, async (scope) => {
      const user = await createAdminUser(scope);
      await prisma.userUnitPermission.create({ data: { userId: user.id, unitConfigId: scope.unitConfigId } });
      redisForTests = await getRedis();
      const { token } = await createAuthSession({ user });
      const vehiclePlate = '99Z12345';
      const payload = {
        businessLocationId: scope.businessLocationId, unitConfigId: scope.unitConfigId,
        vendorName: 'Vendor', driverName: 'Driver', driverPhone: '0900000000',
        vehiclePlate: '99z-123.45', vehicleType: 'TRUCK', receivingUnit: 'EMART',
        goodsType: 'GENERAL_GOODS', poNumber: 'ABC1234', note: scope.prefix,
      };
      const submit = (body: object, userAgent = 'Mozilla/5.0 (Linux; Android 14; K) Mobile') => fetch(`${baseUrl}/api/deliveries/register`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': userAgent, Authorization: `Bearer ${token}` }, body: JSON.stringify(body),
      });
      const responses = await Promise.all(Array.from({ length: 10 }, (_, i) => submit({ ...payload, driverPhone: `09000000${String(i).padStart(2, '0')}` })));
      assert.deepEqual(responses.map((response) => response.status), Array(10).fill(201));
      const bodies = await Promise.all(responses.map((response) => response.json() as Promise<{ registrationCode: string }>));
      assert.equal(new Set(bodies.map((body) => body.registrationCode)).size, 10, 'each registration gets a new code');

      const rows = await prisma.deliveryRegistration.findMany({ where: { vehiclePlate, unitConfigId: scope.unitConfigId } });
      assert.equal(rows.length, 1);
      const histories = await prisma.registrationHistory.findMany({ where: { businessLocationId: scope.businessLocationId, vehiclePlate } });
      assert.equal(histories.length, 10);
      const active = histories.filter((row) => !row.supersededAt);
      assert.equal(active.length, 1);
      assert.equal(active[0].registrationCode, rows[0].registrationCode);
      assert.ok(histories.every((row) => row.deviceType === 'MOBILE' && row.registrationSource === 'MANUAL'));
      assert.ok(histories.filter((row) => row.supersededAt).every((row) => row.supersededByCode));
      const orphanEvents = await prisma.deliveryHistoryEvent.count({
        where: { registrationCode: { in: histories.filter((row) => row.supersededAt).map((row) => row.registrationCode) } },
      });
      assert.equal(orphanEvents, 0);

      const oldCode = histories.find((row) => row.supersededAt)!.registrationCode;
      await assert.rejects(
        checkInLookup({ registrationCode: oldCode }, { businessLocationId: scope.businessLocationId } as AuthUser),
        { code: 'RegistrationSuperseded' },
      );
      const superseded = await findSupersededRegistration(oldCode);
      assert.equal(superseded?.current?.registrationCode, rows[0].registrationCode);
      assert.equal(superseded?.registrationCount, 10);

      const otherOrder = await submit({ ...payload, poNumber: 'XYZ9999' }, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
      assert.equal(otherOrder.status, 409);
      assert.equal(((await otherOrder.json()) as { message: string }).message, 'Biển số xe đã tồn tại!');
      assert.equal(await prisma.registrationHistory.count({ where: { businessLocationId: scope.businessLocationId } }), 10);

      const invalid = await submit({ ...payload, vehiclePlate: '99Z-123' });
      assert.equal(invalid.status, 400);

      await prisma.deliveryRegistration.update({ where: { id: rows[0].id }, data: { status: DeliveryStatus.WAITING, checkinTime: new Date() } });
      assert.equal((await submit(payload)).status, 409);
      await prisma.deliveryRegistration.update({ where: { id: rows[0].id }, data: { status: DeliveryStatus.CANCELLED } });
      const fresh = await submit(payload, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
      assert.equal(fresh.status, 201);
      const freshCode = ((await fresh.json()) as { registrationCode: string }).registrationCode;
      assert.notEqual(freshCode, rows[0].registrationCode);
      const cancelledHistory = await prisma.registrationHistory.findUniqueOrThrow({ where: { registrationCode: rows[0].registrationCode } });
      assert.equal(cancelledHistory.supersededAt, null, 'a cancelled delivery is not superseded');
      const freshHistory = await prisma.registrationHistory.findUniqueOrThrow({ where: { registrationCode: freshCode } });
      assert.equal(freshHistory.deviceType, 'DESKTOP');
    });
  });
});

test('20 concurrent check-ins receive unique ticket numbers', async () => {
  const snapshot = await captureTicketSequence(ReceivingUnit.EMART, VehicleType.TRUCK);
  try {
    await withScope('CHECKIN20', ReceivingUnit.EMART, async (scope) => {
      const deliveries = await Promise.all(
        Array.from({ length: 20 }, (_, i) => createDelivery(scope, i + 1)),
      );

      const results = await Promise.all(
        deliveries.map((delivery) => checkInDelivery({
          deliveryId: delivery.id,
          resultArgs: {},
        })),
      );

      assert.equal(results.filter((result) => result.checkedIn).length, 20);
      const ticketNumbers = results.map((result) => result.delivery?.ticketNumber);
      assert.equal(ticketNumbers.filter((ticketNumber) => ticketNumber !== null).length, 20);
      assert.equal(new Set(ticketNumbers).size, 20);
    });
  } finally {
    await restoreTicketSequence(snapshot);
  }
});

test('5 concurrent scans of the same QR are idempotent', async () => {
  const snapshot = await captureTicketSequence(ReceivingUnit.EMART, VehicleType.TRUCK);
  try {
    await withScope('SAMEQR', ReceivingUnit.EMART, async (scope) => {
      const delivery = await createDelivery(scope, 1);
      const results = await Promise.all(
        Array.from({ length: 5 }, () => checkInDelivery({
          deliveryId: delivery.id,
          resultArgs: {},
        })),
      );

      assert.equal(results.filter((result) => result.checkedIn).length, 1);
      const final = await prisma.deliveryRegistration.findUniqueOrThrow({ where: { id: delivery.id } });
      assert.equal(final.status, DeliveryStatus.WAITING);
      assert.notEqual(final.ticketNumber, null);
      const nonNullTickets = results.map((result) => result.delivery?.ticketNumber).filter(Boolean);
      assert.equal(new Set(nonNullTickets).size, 1);
    });
  } finally {
    await restoreTicketSequence(snapshot);
  }
});

test('check-in is blocked outside enabled delivery windows unless an operator confirms', async () => {
  const snapshot = await captureTicketSequence(ReceivingUnit.EMART, VehicleType.TRUCK);
  try {
    await withScope('WINDOW', ReceivingUnit.EMART, async (scope) => {
      const at = (hhmm: string) => new Date(`${getVNDateKey()}T${hhmm}:00+07:00`);
      const window = await prisma.deliveryTimeWindow.create({
        data: { unitConfigId: scope.unitConfigId, unit: ReceivingUnit.EMART, goodsType: GoodsType.GENERAL_GOODS, startTime: '06:00', endTime: '08:00', enabled: true },
      });
      // Khung của loại hàng khác không ảnh hưởng.
      await prisma.deliveryTimeWindow.create({
        data: { unitConfigId: scope.unitConfigId, unit: ReceivingUnit.EMART, goodsType: GoodsType.FRESH_FOOD, startTime: '01:00', endTime: '02:00', enabled: true },
      });

      const blocked = await createDelivery(scope, 1);
      await assert.rejects(
        checkInDelivery({ deliveryId: blocked.id, resultArgs: {}, now: at('09:00') }),
        { code: 'OutsideDeliveryWindow', message: 'Quá khung giờ giao hàng quy định', details: { deliveryWindows: '06:00–08:00', canOverride: false } },
      );
      await assert.rejects(
        checkInDelivery({ deliveryId: blocked.id, resultArgs: {}, now: at('05:30'), deliveryWindow: { allowOverride: false, override: true } }),
        { code: 'OutsideDeliveryWindow' },
        'CHECKIN cannot self-confirm',
      );
      await assert.rejects(
        checkInDelivery({ deliveryId: blocked.id, resultArgs: {}, now: at('09:00'), deliveryWindow: { allowOverride: true, override: false } }),
        { code: 'OutsideDeliveryWindow', details: { deliveryWindows: '06:00–08:00', canOverride: true } },
      );
      const untouched = await prisma.deliveryRegistration.findUniqueOrThrow({ where: { id: blocked.id } });
      assert.equal(untouched.status, DeliveryStatus.REGISTERED);
      assert.equal(untouched.ticketNumber, null);

      const confirmed = await checkInDelivery({ deliveryId: blocked.id, resultArgs: {}, now: at('09:00'), deliveryWindow: { allowOverride: true, override: true } });
      assert.equal(confirmed.checkedIn, true);
      assert.equal(confirmed.deliveryWindowOverride?.windows, '06:00–08:00');
      const event = await prisma.deliveryHistoryEvent.findFirstOrThrow({ where: { deliveryRegistrationId: blocked.id, eventType: DeliveryHistoryEventType.CHECKED_IN } });
      assert.equal((event.metadata as { deliveryWindowOverride?: boolean }).deliveryWindowOverride, true);

      const inside = await createDelivery(scope, 2);
      assert.equal((await checkInDelivery({ deliveryId: inside.id, resultArgs: {}, now: at('08:00') })).checkedIn, true);

      // The parcel's original window is closed at noon. A verified priority
      // vendor uses its own window after classification in the check-in transaction.
      const priority = await createDelivery(scope, 3);
      await prisma.priorityVendor.create({ data: { unitConfigId: scope.unitConfigId, unit: ReceivingUnit.EMART, vendorCode: '001', vendorName: 'Supplier' } });
      await prisma.deliveryRegistration.update({ where: { id: priority.id }, data: { vendorCode: '001', vendorCodeVerified: true } });
      await prisma.deliveryTimeWindow.create({ data: { unitConfigId: scope.unitConfigId, unit: ReceivingUnit.EMART, goodsType: GoodsType.PRIORITY_VENDOR, startTime: '11:00', endTime: '13:00' } });
      await assert.rejects(checkInDelivery({ deliveryId: priority.id, resultArgs: {}, now: at('07:00') }), { code: 'OutsideDeliveryWindow' });
      const admitted = await checkInDelivery({ deliveryId: priority.id, resultArgs: {}, now: at('12:00') });
      assert.equal(admitted.delivery?.goodsType, GoodsType.PRIORITY_VENDOR);

      // Disabling the unit restores original goods and that type's window even for a listed vendor.
      await prisma.unitConfig.update({ where: { id: scope.unitConfigId }, data: { priorityVendorEnabled: false } });
      const pending = await createDelivery(scope, 5, { goodsType: GoodsType.PRIORITY_VENDOR });
      await prisma.deliveryRegistration.update({ where: { id: pending.id }, data: {
        vendorCode: '001', vendorCodeVerified: true, priorityVendor: true, originalGoodsType: GoodsType.GENERAL_GOODS,
      } });
      await assert.rejects(checkInDelivery({ deliveryId: pending.id, resultArgs: {}, now: at('12:00') }), { code: 'OutsideDeliveryWindow' });
      const ordinary = await checkInDelivery({ deliveryId: pending.id, resultArgs: {}, now: at('07:00') });
      assert.equal(ordinary.delivery?.goodsType, GoodsType.GENERAL_GOODS);
      assert.equal(ordinary.delivery?.priorityVendor, false);

      const staff = await createAdminUser(scope);
      const manual = await registerDelivery({
        businessLocationId: scope.businessLocationId, unitConfigId: scope.unitConfigId, receivingUnit: ReceivingUnit.EMART,
        driverName: 'Driver', driverPhone: '0900000000', vehiclePlate: '51C12345', vehicleType: VehicleType.TRUCK,
        vendorName: '', vendorCode: '001', goodsType: GoodsType.GENERAL_GOODS, poNumber: 'PO', note: scope.prefix,
        manualRegistration: true,
      }, {}, { ...staff, role: 'SUPERADMIN', operationUnits: [], manageableUnits: [], unitPermissions: [], capabilities: [] });
      assert.equal(manual.registrationSource, 'MANUAL');
      assert.equal(manual.vendorCodeVerified, false);
      assert.equal(manual.goodsType, GoodsType.GENERAL_GOODS);
      await prisma.unitConfig.update({ where: { id: scope.unitConfigId }, data: { priorityVendorEnabled: true } });
      await assert.rejects(checkInDelivery({ deliveryId: manual.id, resultArgs: {}, now: at('07:00') }), { code: 'OutsideDeliveryWindow' });
      const reclassified = await checkInDelivery({ deliveryId: manual.id, resultArgs: {}, now: at('12:00') });
      assert.equal(reclassified.delivery?.goodsType, GoodsType.PRIORITY_VENDOR);
      assert.equal(reclassified.delivery?.originalGoodsType, GoodsType.GENERAL_GOODS);

      // Tắt khung giờ = cho check-in cả ngày.
      await prisma.deliveryTimeWindow.update({ where: { id: window.id }, data: { enabled: false } });
      const freeDay = await createDelivery(scope, 4);
      assert.equal((await checkInDelivery({ deliveryId: freeDay.id, resultArgs: {}, now: at('22:00') })).checkedIn, true);
    });
  } finally {
    await restoreTicketSequence(snapshot);
  }
});

test('5 concurrent manual calls for one delivery create one call and four recall events', async () => {
  await withScope('MANUALONE', ReceivingUnit.EMART, async (scope) => {
    const [slot, user] = await Promise.all([
      createSlot(scope, { suffix: 'S1', autoAssign: false }),
      createAdminUser(scope),
    ]);
    const delivery = await createDelivery(scope, 1, {
      status: DeliveryStatus.WAITING,
      checkinTime: new Date(),
    });

    const results = await Promise.all(
      Array.from({ length: 5 }, () => manualCallDelivery({
        deliveryId: delivery.id,
        slotId: slot.id,
        calledByUserId: user.id,
      })),
    );

    assert.equal(results.filter((result) => manualCallResultIsSuccess(result)).length, 5);
    assert.equal(
      results.filter((result) => manualCallResultIsSuccess(result) && result.historyEventCreated).length,
      5,
    );
    const callEvents = await prisma.deliveryHistoryEvent.count({
      where: {
        originalDeliveryId: delivery.id,
        eventType: { in: [DeliveryHistoryEventType.MANUAL_CALLED, DeliveryHistoryEventType.RECALLED] },
      },
    });
    const final = await prisma.deliveryRegistration.findUniqueOrThrow({ where: { id: delivery.id } });
    assert.equal(callEvents, 5);
    assert.equal(final.status, DeliveryStatus.CALLED);
    assert.equal(final.assignedSlotId, slot.id);
  });
});

test('two dashboard borrow confirmations cannot move or recall the same waiting vehicle twice', async () => {
  await withScope('BORROWRACE', ReceivingUnit.EMART, async scope => {
    const [a, b, user] = await Promise.all([
      createSlot(scope, { suffix: 'A', autoAssign: false }),
      createSlot(scope, { suffix: 'B', autoAssign: false }),
      createAdminUser(scope),
    ]);
    const delivery = await createDelivery(scope, 1, { status: DeliveryStatus.WAITING, checkinTime: new Date() });
    const results = await Promise.all([a, b].map(slot => manualCallDelivery({
      deliveryId: delivery.id, slotId: slot.id, calledByUserId: user.id, waitingOnly: true,
    })));
    assert.deepEqual(results.map(result => result.outcome).sort(), ['called', 'invalid_status']);
    assert.equal(await prisma.deliveryHistoryEvent.count({ where: { originalDeliveryId: delivery.id } }), 1);
  });
});

test('auto-cancel no-show skips CALLED deliveries when unit setting is disabled', async () => {
  await withScope('AUTOCANCELOFF', ReceivingUnit.EMART, async (scope) => {
    await prisma.unitConfig.update({
      where: { id: scope.unitConfigId },
      data: { autoCancelCalledEnabled: false, autoCancelCalledAfterMinutes: 5 },
    });
    const slot = await createSlot(scope, { suffix: 'S1' });
    const calledTime = new Date(Date.now() - 30 * 60_000);
    const delivery = await createDelivery(scope, 1, {
      status: DeliveryStatus.CALLED,
      assignedSlotId: slot.id,
      calledTime,
    });
    await createCallEvent(scope, delivery, slot.id, calledTime);

    const result = await autoCancelCalledNoShowDeliveries();

    const final = await prisma.deliveryRegistration.findUniqueOrThrow({ where: { id: delivery.id } });
    assert.equal(final.status, DeliveryStatus.CALLED);
    assert.equal(result.succeeded, 0);
  });
});

test('close daily archives REGISTERED deliveries for the business date', async () => {
  await withScope('CLOSEDAILY', ReceivingUnit.EMART, async (scope) => {
    const businessDate = localDateTimeAfterDays(60, 0, 0).slice(0, 10);
    const delivery = await createDelivery(scope, 1, {
      status: DeliveryStatus.REGISTERED,
      requestedTime: new Date(`${businessDate}T00:00:00+07:00`),
      poNumber: 'PO0473829156',
    });

    const result = await closeDailyDeliveries({ businessDate });

    assert.equal(result.succeeded, 1);
    const removed = await prisma.deliveryRegistration.findUnique({ where: { id: delivery.id } });
    assert.equal(removed, null);
    const history = await prisma.deliveryHistory.findFirstOrThrow({ where: { originalDeliveryId: delivery.id } });
    assert.equal(history.finalStatus, 'EXPIRED');
    assert.equal(history.closeReason, 'Không tới check-in');
  });
});

test('manual close daily processes only the selected BusinessLocation', async () => {
  await withScope('CLOSESCOPEA', ReceivingUnit.EMART, async (scopeA) => {
    await withScope('CLOSESCOPEB', ReceivingUnit.EMART, async (scopeB) => {
      const businessDate = localDateTimeAfterDays(61, 0, 0).slice(0, 10);
      const requestedTime = new Date(`${businessDate}T00:00:00+07:00`);
      const [deliveryA, deliveryB] = await Promise.all([
        createDelivery(scopeA, 1, { status: DeliveryStatus.REGISTERED, requestedTime }),
        createDelivery(scopeB, 1, { status: DeliveryStatus.REGISTERED, requestedTime }),
      ]);

      const result = await closeDailyDeliveries({
        businessDate,
        businessLocationId: scopeA.businessLocationId,
        trigger: 'MANUAL',
      });

      assert.equal(result.succeeded, 1);
      const [removedA, untouchedB, historyA, historyB] = await Promise.all([
        prisma.deliveryRegistration.findUnique({ where: { id: deliveryA.id } }),
        prisma.deliveryRegistration.findUnique({ where: { id: deliveryB.id } }),
        prisma.deliveryHistory.findUnique({ where: { originalDeliveryId: deliveryA.id } }),
        prisma.deliveryHistory.findUnique({ where: { originalDeliveryId: deliveryB.id } }),
      ]);
      assert.equal(removedA, null);
      assert.equal(historyA?.finalStatus, 'EXPIRED');
      assert.equal(untouchedB?.status, DeliveryStatus.REGISTERED);
      assert.equal(historyB, null);
    });
  });
});

test('auto-cancel no-show cancels overdue CALLED delivery and leaves row for archive job', async () => {
  await withScope('AUTOCANCELON', ReceivingUnit.EMART, async (scope) => {
    await prisma.unitConfig.update({
      where: { id: scope.unitConfigId },
      data: { autoCancelCalledEnabled: true, autoCancelCalledAfterMinutes: 5 },
    });
    const slot = await createSlot(scope, { suffix: 'S1' });
    const calledTime = new Date(Date.now() - 30 * 60_000);
    const delivery = await createDelivery(scope, 1, {
      status: DeliveryStatus.CALLED,
      assignedSlotId: slot.id,
      calledTime,
    });
    await createCallEvent(scope, delivery, slot.id, calledTime);

    const result = await autoCancelCalledNoShowDeliveries();

    assert.equal(result.succeeded, 1);
    const final = await prisma.deliveryRegistration.findUniqueOrThrow({ where: { id: delivery.id } });
    assert.equal(final.status, DeliveryStatus.CANCELLED);
    assert.equal(final.cancelReason, 'Tài xế check-in rồi nhưng không vào');

    const event = await prisma.deliveryHistoryEvent.findFirstOrThrow({
      where: { originalDeliveryId: delivery.id, eventType: DeliveryHistoryEventType.CANCELLED },
      orderBy: { occurredAt: 'desc' },
    });
    assert.equal(event.message, 'Tài xế check-in rồi nhưng không vào');
    assert.equal(event.reason, 'Tài xế check-in rồi nhưng không vào');

    const history = await prisma.deliveryHistory.findFirst({ where: { originalDeliveryId: delivery.id } });
    assert.equal(history, null);
  });
});

test('10 concurrent motorbike manual calls do not exceed slot maxCapacity=3', async () => {
  await withScope('CAPACITY3', ReceivingUnit.EMART, async (scope) => {
    const [slot, user] = await Promise.all([
      createSlot(scope, { suffix: 'M1', vehicleType: VehicleType.MOTORBIKE, maxCapacity: 3, autoAssign: false, acceptedGoods: [GoodsType.GENERAL_GOODS] }),
      createAdminUser(scope),
    ]);
    const deliveries = await Promise.all(
      Array.from({ length: 10 }, (_, i) => createDelivery(scope, i + 1, {
        status: DeliveryStatus.WAITING,
        vehicleType: VehicleType.MOTORBIKE,
        goodsType: Object.values(GoodsType)[i % Object.values(GoodsType).length],
        checkinTime: new Date(Date.now() + i),
      })),
    );

    const results = await Promise.all(
      deliveries.map((delivery) => manualCallDelivery({
        deliveryId: delivery.id,
        slotId: slot.id,
        calledByUserId: user.id,
      })),
    );

    const calledCount = await prisma.deliveryRegistration.count({
      where: {
        assignedSlotId: slot.id,
        status: {
          in: [
            DeliveryStatus.CALLED,
            DeliveryStatus.RECEIVING,

          ],
        },
      },
    });
    const callEvents = await prisma.deliveryHistoryEvent.count({
      where: {
        slotId: slot.id,
        eventType: DeliveryHistoryEventType.MANUAL_CALLED,
      },
    });
    assert.equal(calledCount, 3);
    assert.equal(callEvents, 3);
    assert.equal(results.filter((result) => manualCallResultIsSuccess(result) && result.historyEventCreated).length, 3);
  });
});

test('concurrent complete requests complete once and reconcile slot to AVAILABLE', async () => {
  await withScope('COMPLETE1', ReceivingUnit.EMART, async (scope) => {
    const slot = await createSlot(scope, { suffix: 'S1' });
    const delivery = await createDelivery(scope, 1, {
      status: DeliveryStatus.CALLED,
      assignedSlotId: slot.id,
      calledTime: new Date(),
    });
    await prisma.slot.update({
      where: { id: slot.id },
      data: { status: SlotStatus.OCCUPIED, currentDeliveryId: delivery.id },
    });

    const results = await Promise.all(
      Array.from({ length: 5 }, () => completeDelivery(delivery.id)),
    );

    assert.equal(results.filter((result) => result.changed).length, 1);
    const [finalDelivery, finalSlot] = await Promise.all([
      prisma.deliveryRegistration.findUniqueOrThrow({ where: { id: delivery.id } }),
      prisma.slot.findUniqueOrThrow({ where: { id: slot.id } }),
    ]);
    assert.equal(finalDelivery.status, DeliveryStatus.COMPLETED);
    assert.equal(finalSlot.status, SlotStatus.AVAILABLE);
    assert.equal(finalSlot.currentDeliveryId, null);
  });
});

test('3 concurrent complete requests trigger auto-assign for the next delivery only once', async (t) => {
  await withScope('COMPAUTO', ReceivingUnit.EMART, async (scope) => {
    if (await skipAutoAssignIfForeignWaiting(t, scope.prefix, ReceivingUnit.EMART, VehicleType.TRUCK)) return;
    const slot = await createSlot(scope, { suffix: 'S1' });
    const active = await createDelivery(scope, 1, {
      status: DeliveryStatus.CALLED,
      assignedSlotId: slot.id,
      calledTime: new Date(Date.now() - 60_000),
    });
    const next = await createDelivery(scope, 2, {
      status: DeliveryStatus.WAITING,
      checkinTime: new Date(),
    });
    await prisma.slot.update({
      where: { id: slot.id },
      data: { status: SlotStatus.OCCUPIED, currentDeliveryId: active.id },
    });

    const results = await Promise.all(
      Array.from({ length: 3 }, async () => {
        const result = await completeDelivery(active.id);
        if (result.changed) {
          await triggerAutoAssign(ReceivingUnit.EMART, {
            businessLocationId: scope.businessLocationId,
            unitConfigId: scope.unitConfigId,
          });
        }
        return result;
      }),
    );

    const [finalActive, finalNext, finalSlot] = await Promise.all([
      prisma.deliveryRegistration.findUniqueOrThrow({ where: { id: active.id } }),
      prisma.deliveryRegistration.findUniqueOrThrow({ where: { id: next.id } }),
      prisma.slot.findUniqueOrThrow({ where: { id: slot.id } }),
    ]);
    const nextCallEvents = await prisma.deliveryHistoryEvent.count({
      where: {
        originalDeliveryId: next.id,
        eventType: DeliveryHistoryEventType.AUTO_ASSIGNED,
      },
    });
    assert.equal(results.filter((result) => result.changed).length, 1);
    assert.equal(finalActive.status, DeliveryStatus.COMPLETED);
    assert.equal(finalNext.status, DeliveryStatus.CALLED);
    assert.equal(finalNext.assignedSlotId, slot.id);
    assert.equal(nextCallEvents, 1);
    assert.equal(finalSlot.status, SlotStatus.OCCUPIED);
    assert.equal(finalSlot.currentDeliveryId, next.id);
  });
});

test('auto-assign accepts PRIORITY_VENDOR when the slot accepts all goods', async (t) => {
  await withScope('PVALL', ReceivingUnit.EMART, async (scope) => {
    if (await skipAutoAssignIfForeignWaiting(t, scope.prefix, ReceivingUnit.EMART, VehicleType.TRUCK)) return;
    const slot = await createSlot(scope, { suffix: 'S1', acceptedGoods: Object.values(GoodsType) });
    const delivery = await createDelivery(scope, 1, {
      status: DeliveryStatus.WAITING,
      goodsType: GoodsType.PRIORITY_VENDOR,
      checkinTime: new Date(),
    });

    const called = await triggerAutoAssign(ReceivingUnit.EMART, {
      businessLocationId: scope.businessLocationId,
      unitConfigId: scope.unitConfigId,
    });

    const [finalDelivery, finalSlot] = await Promise.all([
      prisma.deliveryRegistration.findUniqueOrThrow({ where: { id: delivery.id } }),
      prisma.slot.findUniqueOrThrow({ where: { id: slot.id } }),
    ]);
    assert.equal(called, 1);
    assert.equal(finalDelivery.status, DeliveryStatus.CALLED);
    assert.equal(finalSlot.status, SlotStatus.OCCUPIED);
    assert.equal(finalSlot.currentDeliveryId, delivery.id);
  });
});

test('auto-assign excludes PRIORITY_VENDOR when it is not in acceptedGoods', async (t) => {
  await withScope('PVEXCLUDED', ReceivingUnit.EMART, async (scope) => {
    if (await skipAutoAssignIfForeignWaiting(t, scope.prefix, ReceivingUnit.EMART, VehicleType.TRUCK)) return;
    const slot = await createSlot(scope, { suffix: 'S1', acceptedGoods: [GoodsType.FRESH_FOOD], goodsPriority: [GoodsType.PRIORITY_VENDOR] });
    const delivery = await createDelivery(scope, 1, { status: DeliveryStatus.WAITING, goodsType: GoodsType.PRIORITY_VENDOR, checkinTime: new Date() });
    const called = await triggerAutoAssign(ReceivingUnit.EMART, { businessLocationId: scope.businessLocationId, unitConfigId: scope.unitConfigId });
    assert.equal(called, 0);
    assert.equal((await prisma.deliveryRegistration.findUniqueOrThrow({ where: { id: delivery.id } })).status, DeliveryStatus.WAITING);
    assert.equal((await prisma.slot.findUniqueOrThrow({ where: { id: slot.id } })).status, SlotStatus.AVAILABLE);
  });
});

test('auto-assign prioritizes FRESH_FOOD over older general goods for normal slot', async (t) => {
  await withScope('FRESHFIRST', ReceivingUnit.EMART, async (scope) => {
    if (await skipAutoAssignIfForeignWaiting(t, scope.prefix, ReceivingUnit.EMART, VehicleType.TRUCK)) return;
    const slot = await createSlot(scope, { suffix: 'S1', acceptedGoods: [] });
    const olderGeneral = await createDelivery(scope, 1, {
      status: DeliveryStatus.WAITING,
      goodsType: GoodsType.GENERAL_GOODS,
      checkinTime: new Date(Date.now() - 60_000),
    });
    const fresh = await createDelivery(scope, 2, {
      status: DeliveryStatus.WAITING,
      goodsType: GoodsType.FRESH_FOOD,
      checkinTime: new Date(),
    });

    const called = await triggerAutoAssign(ReceivingUnit.EMART, {
      businessLocationId: scope.businessLocationId,
      unitConfigId: scope.unitConfigId,
    });

    const [finalFresh, finalGeneral] = await Promise.all([
      prisma.deliveryRegistration.findUniqueOrThrow({ where: { id: fresh.id } }),
      prisma.deliveryRegistration.findUniqueOrThrow({ where: { id: olderGeneral.id } }),
    ]);
    assert.equal(called, 1);
    assert.equal(finalFresh.status, DeliveryStatus.CALLED);
    assert.equal(finalFresh.assignedSlotId, slot.id);
    assert.equal(finalGeneral.status, DeliveryStatus.WAITING);
  });
});

test('auto-assign follows slot goodsPriority before FIFO within the same goods type', async (t) => {
  await withScope('PRIORITYCFG', ReceivingUnit.EMART, async (scope) => {
    if (await skipAutoAssignIfForeignWaiting(t, scope.prefix, ReceivingUnit.EMART, VehicleType.TRUCK)) return;
    const slot = await createSlot(scope, {
      suffix: 'S1',
      acceptedGoods: [GoodsType.FRESH_FOOD, GoodsType.PRIORITY_VENDOR],
      goodsPriority: [GoodsType.PRIORITY_VENDOR, GoodsType.FRESH_FOOD],
    });
    const olderFresh = await createDelivery(scope, 1, {
      status: DeliveryStatus.WAITING,
      goodsType: GoodsType.FRESH_FOOD,
      checkinTime: new Date(Date.now() - 20_000),
    });
    const newerGeneral = await createDelivery(scope, 2, {
      status: DeliveryStatus.WAITING,
      goodsType: GoodsType.PRIORITY_VENDOR,
      checkinTime: new Date(Date.now() - 10_000),
    });

    const called = await triggerAutoAssign(ReceivingUnit.EMART, {
      businessLocationId: scope.businessLocationId,
      unitConfigId: scope.unitConfigId,
    });

    const [finalFresh, finalGeneral] = await Promise.all([
      prisma.deliveryRegistration.findUniqueOrThrow({ where: { id: olderFresh.id } }),
      prisma.deliveryRegistration.findUniqueOrThrow({ where: { id: newerGeneral.id } }),
    ]);
    assert.equal(called, 1);
    assert.equal(finalGeneral.status, DeliveryStatus.CALLED);
    assert.equal(finalGeneral.assignedSlotId, slot.id);
    assert.equal(finalFresh.status, DeliveryStatus.WAITING);
  });
});

test('auto-assign never takes a same-unit waiting delivery from another BusinessLocation', async () => {
  await withScope('AUTOSCOPEA', ReceivingUnit.EMART, async (scopeA) => {
    await withScope('AUTOSCOPEB', ReceivingUnit.EMART, async (scopeB) => {
      const slotA = await createSlot(scopeA, { suffix: 'S1' });
      const deliveryB = await createDelivery(scopeB, 1, {
        status: DeliveryStatus.WAITING,
        checkinTime: new Date(Date.now() - 60_000),
      });
      const deliveryA = await createDelivery(scopeA, 1, {
        status: DeliveryStatus.WAITING,
        checkinTime: new Date(),
      });

      const called = await triggerAutoAssign(ReceivingUnit.EMART, {
        businessLocationId: scopeA.businessLocationId,
        unitConfigId: scopeA.unitConfigId,
      });

      assert.equal(called, 1);
      const [finalA, finalB] = await Promise.all([
        prisma.deliveryRegistration.findUniqueOrThrow({ where: { id: deliveryA.id } }),
        prisma.deliveryRegistration.findUniqueOrThrow({ where: { id: deliveryB.id } }),
      ]);
      assert.equal(finalA.status, DeliveryStatus.CALLED);
      assert.equal(finalA.assignedSlotId, slotA.id);
      assert.equal(finalB.status, DeliveryStatus.WAITING);
      assert.equal(finalB.assignedSlotId, null);
    });
  });
});

test('manual call rejects a same-unit slot from another BusinessLocation', async () => {
  await withScope('MANUALSCOPEA', ReceivingUnit.EMART, async (scopeA) => {
    await withScope('MANUALSCOPEB', ReceivingUnit.EMART, async (scopeB) => {
      const [slotB, userA] = await Promise.all([
        createSlot(scopeB, { suffix: 'S1' }),
        createAdminUser(scopeA),
      ]);
      const deliveryA = await createDelivery(scopeA, 1, {
        status: DeliveryStatus.WAITING,
        checkinTime: new Date(),
      });

      const result = await manualCallDelivery({
        deliveryId: deliveryA.id,
        slotId: slotB.id,
        calledByUserId: userA.id,
      });

      assert.equal(result.outcome, 'slot_mismatch');
      const unchanged = await prisma.deliveryRegistration.findUniqueOrThrow({ where: { id: deliveryA.id } });
      assert.equal(unchanged.status, DeliveryStatus.WAITING);
      assert.equal(unchanged.assignedSlotId, null);
    });
  });
});

test('manual call accepts either vehicle type in a different-type slot and still enforces capacity', async () => {
  await withScope('CROSSVEHICLE', ReceivingUnit.EMART, async (scope) => {
    const [truckSlot, motorbikeSlot, user] = await Promise.all([
      createSlot(scope, { suffix: 'T1', vehicleType: VehicleType.TRUCK, maxCapacity: 2, autoAssign: false }),
      createSlot(scope, { suffix: 'M1', vehicleType: VehicleType.MOTORBIKE, maxCapacity: 1, autoAssign: false }),
      createAdminUser(scope),
    ]);
    const [truck, motorbikeA, motorbikeB, extra] = await Promise.all([
      createDelivery(scope, 1, { status: DeliveryStatus.WAITING, vehicleType: VehicleType.TRUCK, checkinTime: new Date() }),
      createDelivery(scope, 2, { status: DeliveryStatus.WAITING, vehicleType: VehicleType.MOTORBIKE, checkinTime: new Date() }),
      createDelivery(scope, 3, { status: DeliveryStatus.WAITING, vehicleType: VehicleType.MOTORBIKE, checkinTime: new Date(Date.now() + 1000) }),
      createDelivery(scope, 4, { status: DeliveryStatus.WAITING, vehicleType: VehicleType.TRUCK, checkinTime: new Date(Date.now() + 1000) }),
    ]);
    const call = (deliveryId: string, slotId: string) => manualCallDelivery({ deliveryId, slotId, calledByUserId: user.id });
    assert.equal((await call(truck.id, motorbikeSlot.id)).outcome, 'called');
    assert.equal((await call(motorbikeA.id, truckSlot.id)).outcome, 'called');
    assert.equal((await call(motorbikeB.id, truckSlot.id)).outcome, 'called');
    assert.equal((await call(extra.id, truckSlot.id)).outcome, 'slot_full');
    assert.equal(await prisma.deliveryHistoryEvent.count({ where: { originalDeliveryId: { in: [truck.id, motorbikeA.id, motorbikeB.id] }, eventType: DeliveryHistoryEventType.MANUAL_CALLED } }), 3);
    const remaining = await prisma.deliveryRegistration.findUniqueOrThrow({ where: { id: extra.id } });
    assert.equal(remaining.status, DeliveryStatus.WAITING);
    assert.equal(remaining.assignedSlotId, null);
  });
});

test('registration offers both vehicle types when the unit has only one slot type', async () => {
  await withScope('VEHICLEOPTIONS', ReceivingUnit.EMART, async (scope) => {
    await createSlot(scope, { suffix: 'M1', vehicleType: VehicleType.MOTORBIKE, maxCapacity: 2 });
    const result = await getVehicleAvailability(ReceivingUnit.EMART, { goodsType: GoodsType.GENERAL_GOODS }, {
      businessLocationId: scope.businessLocationId, unitConfigId: scope.unitConfigId,
    });
    assert.deepEqual(result.vehicles.map((entry) => entry.vehicleType), [VehicleType.TRUCK, VehicleType.MOTORBIKE]);
    assert.ok(result.vehicles.every((entry) => entry.slotCount === 1 && entry.capacity === 2));
  });
});

test('bulk slot reconcile changes only slots in the authenticated BusinessLocation', async () => {
  await withScope('RECONCILESCOPEA', ReceivingUnit.EMART, async (scopeA) => {
    await withScope('RECONCILESCOPEB', ReceivingUnit.EMART, async (scopeB) => {
      const [slotA, slotB, userA] = await Promise.all([
        createSlot(scopeA, { suffix: 'S1' }),
        createSlot(scopeB, { suffix: 'S1' }),
        createAdminUser(scopeA),
      ]);
      await prisma.slot.updateMany({
        where: { id: { in: [slotA.id, slotB.id] } },
        data: { status: SlotStatus.OCCUPIED },
      });

      await reconcileSlots(true, false, { businessLocationId: scopeA.businessLocationId }, {
        id: userA.id,
        email: userA.email,
        role: userA.role,
        name: userA.name,
        unit: userA.unit,
        businessLocationId: userA.businessLocationId,
        operationUnits: [{
          id: scopeA.unitConfigId,
          code: ReceivingUnit.EMART,
          displayName: 'Test unit',
          shortName: 'Test',
          icon: null,
          businessLocationId: scopeA.businessLocationId,
          isActive: true,
        }],
        manageableUnits: [],
        unitPermissions: [],
        capabilities: [],
      });

      const [finalA, finalB] = await Promise.all([
        prisma.slot.findUniqueOrThrow({ where: { id: slotA.id } }),
        prisma.slot.findUniqueOrThrow({ where: { id: slotB.id } }),
      ]);
      assert.equal(finalA.status, SlotStatus.AVAILABLE);
      assert.equal(finalB.status, SlotStatus.OCCUPIED);
    });
  });
});
