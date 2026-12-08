const assert = require('node:assert/strict');
const test = require('node:test');

test('a partly occupied slot in another unit is available until its last place is taken', async () => {
  const owner = { id: 'emart', unit: 'EMART', businessLocationId: 'location', isActive: true };
  const lender = { id: 'tenant', unit: 'TENANT', businessLocationId: 'location', isActive: true };
  const makeSlot = (id, unit, vehicleType, maxCapacity, status = 'AVAILABLE') => ({
    id, name: id, assignedUnit: unit.unit, vehicleType, maxCapacity, status, isActive: true,
    zone: { id: unit.id, code: unit.id, name: unit.id, unitConfig: unit },
  });
  const sharedSlot = makeSlot('shared', lender, 'TRUCK', 2, 'OCCUPIED');
  const slots = [
    sharedSlot,
    makeSlot('bikes', owner, 'MOTORBIKE', 1),
    makeSlot('reserved', owner, 'TRUCK', 1, 'RESERVED'),
    makeSlot('remote', { ...lender, businessLocationId: 'elsewhere' }, 'TRUCK', 1),
  ];
  const makeDelivery = (id, status, assignedSlotId = null) => ({
    id, status, assignedSlotId, unitConfigId: owner.id, receivingUnit: owner.unit, vehicleType: 'TRUCK',
  });
  const deliveries = [
    makeDelivery('first', 'CALLED', sharedSlot.id),
    makeDelivery('second', 'WAITING'),
    makeDelivery('third', 'WAITING'),
  ];
  const occupants = ({ assignedSlotId, id, status }) => deliveries.filter((delivery) =>
    delivery.assignedSlotId === assignedSlotId && delivery.id !== id?.not && status.in.includes(delivery.status),
  );
  const prisma = {
    $transaction: (run) => run(prisma),
    $queryRaw: async () => [{ id: sharedSlot.id }],
    unitConfig: {
      findUnique: async () => owner,
      findMany: async () => [owner],
    },
    slot: {
      findUnique: async () => sharedSlot,
      update: async ({ data }) => Object.assign(sharedSlot, data),
      findMany: async ({ where, select }) => {
        if (!select._count) return slots.filter((slot) => slot.zone.unitConfig === owner);
        return slots.filter((slot) =>
          slot.isActive === where.isActive
          && !where.status.notIn.includes(slot.status)
          && (!where.vehicleType || slot.vehicleType === where.vehicleType)
          && slot.zone.unitConfig.businessLocationId === where.zone.unitConfig.businessLocationId
          && slot.zone.unitConfig.isActive === where.zone.unitConfig.isActive,
        ).map((slot) => ({
          ...slot,
          _count: { deliveries: occupants({ assignedSlotId: slot.id, ...select._count.select.deliveries.where }).length },
        }));
      },
    },
    deliveryRegistration: {
      findUnique: async ({ where }) => deliveries.find((delivery) => delivery.id === where.id),
      findMany: async ({ where }) => where.assignedSlotId
        ? occupants(where)
        : deliveries.filter((delivery) => where.AND[0].status.in?.includes(delivery.status)),
      count: async ({ where }) => occupants(where).length,
      update: async ({ where, data }) => Object.assign(deliveries.find((delivery) => delivery.id === where.id), data),
    },
  };
  const stub = (path, exports) => {
    const id = require.resolve(path);
    require.cache[id] = { id, filename: id, loaded: true, exports };
  };
  stub('../lib/prisma.ts', { prisma });
  stub('../modules/history/historyRepository.ts', { getCallHistoryCounts: async () => new Map() });
  stub('../modules/history/historyService.ts', { recordDeliveryEvent: async () => {} });
  stub('../services/unitPermission.ts', { getUserUnitPermissions: async () => [owner] });

  const { getBorrowableSlots } = require('../modules/deliveries/deliveryService.ts');
  const { manualCallDelivery } = require('../services/manualCallDelivery.ts');
  const router = require('../routes/dashboard.ts').default;
  const dispatchHandler = router.stack.find(({ route }) => route?.path === '/dispatch').route.stack.at(-1).handle;
  const user = { id: 'admin', role: 'ADMIN_OPE', businessLocationId: 'location', operationUnits: [owner] };
  const dispatch = () => new Promise((resolve, reject) =>
    dispatchHandler({ user, scope: { businessLocationId: user.businessLocationId } }, { json: resolve }, reject),
  );

  const before = await getBorrowableSlots('second', user);
  assert.deepEqual(before.sameUnit, []);
  assert.deepEqual(before.otherUnits.map(({ id, activeCount }) => [id, activeCount]), [[sharedSlot.id, 1]]);
  assert.equal((await dispatch()).EMART.active.find(({ id }) => id === 'second').hasManualCallSlot, true);

  const call = (deliveryId) => manualCallDelivery({ deliveryId, slotId: sharedSlot.id, calledByUserId: user.id });
  assert.equal((await call('second')).outcome, 'called');
  assert.equal((await call('third')).outcome, 'slot_full');
  assert.equal((await call('second')).outcome, 'recalled');

  assert.deepEqual((await getBorrowableSlots('third', user)).otherUnits, []);
  assert.equal((await dispatch()).EMART.active.find(({ id }) => id === 'third').hasManualCallSlot, false);

  deliveries[0].status = 'COMPLETED';
  assert.equal((await dispatch()).EMART.active.find(({ id }) => id === 'third').hasManualCallSlot, true);
});
