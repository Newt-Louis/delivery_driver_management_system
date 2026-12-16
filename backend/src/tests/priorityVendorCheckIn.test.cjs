const assert = require('node:assert/strict');
const test = require('node:test');

test('check-in rechecks scoped vendor before issuing ticket and stores classification', async (t) => {
  const prismaPath = require.resolve('../lib/prisma.ts');
  const ticketPath = require.resolve('../services/ticketSequence.ts');
  const historyPath = require.resolve('../modules/history/historyService.ts');
  for (const path of [prismaPath, ticketPath, historyPath]) require(path);
  const original = [prismaPath, ticketPath, historyPath].map((path) => require.cache[path].exports);
  let current = { id: 'delivery', status: 'REGISTERED', vendorCodeVerified: true, vendorCode: ' ncc1 ', unitConfigId: 'unit-id', receivingUnit: 'EMART', vehicleType: 'TRUCK', goodsType: 'GENERAL_GOODS', originalGoodsType: 'GENERAL_GOODS' };
  let active = true;
  let ticketCalls = 0;
  let event;
  const tx = {
    $queryRaw: async () => [],
    unitGoodsType: { findFirst: async ({ where }) => ({ id: where.baseType }) },
    deliveryTimeWindow: { findMany: async () => [] },
    deliveryRegistration: {
      findUnique: async () => current,
      update: async ({ data }) => ({ ...current, ...data }),
    },
    priorityVendor: { findFirst: async ({ where }) => {
      assert.deepEqual(where, { vendorCode: 'NCC1', unit: 'EMART', unitConfigId: 'unit-id', active: true, unitConfig: { priorityVendorEnabled: true } });
      return active ? { id: 'vendor' } : null;
    } },
  };
  require.cache[prismaPath].exports = { prisma: { $transaction: async (callback) => callback(tx) } };
  require.cache[ticketPath].exports = { reserveTicketNumber: async () => { ticketCalls++; return 1; } };
  require.cache[historyPath].exports = { recordDeliveryEvent: async (_delivery, data) => { event = data; } };
  t.after(() => [prismaPath, ticketPath, historyPath].forEach((path, index) => { require.cache[path].exports = original[index]; }));
  const { checkInDelivery } = require('../services/checkInDelivery.ts');
  const first = await checkInDelivery({ deliveryId: 'delivery', resultArgs: {} });
  assert.equal(first.delivery.goodsType, 'PRIORITY_VENDOR');
  assert.equal(first.delivery.priorityVendor, true);
  assert.equal(first.delivery.status, 'WAITING');
  assert.equal(event.metadata.goodsType, 'PRIORITY_VENDOR');
  active = false;
  current = { ...current, goodsType: 'PRIORITY_VENDOR', originalGoodsType: 'FRESH_FOOD' };
  const second = await checkInDelivery({ deliveryId: 'delivery', resultArgs: {} });
  assert.equal(second.delivery.goodsType, 'FRESH_FOOD');
  assert.equal(second.delivery.priorityVendor, false);
  current = { ...current, originalGoodsType: null };
  await assert.rejects(checkInDelivery({ deliveryId: 'delivery', resultArgs: {} }), { code: 'OriginalGoodsTypeUnknown' });
  assert.equal(ticketCalls, 2);
  current = { ...current, status: 'WAITING' };
  assert.equal((await checkInDelivery({ deliveryId: 'delivery', resultArgs: {} })).checkedIn, false);
  assert.equal(ticketCalls, 2);
  active = true;
  current = { ...current, status: 'REGISTERED', vendorCodeVerified: false, priorityVendor: false, goodsType: 'GENERAL_GOODS', originalGoodsType: 'GENERAL_GOODS' };
  for (const source of [null, 'QUICK', 'MANUAL']) {
    current.registrationSource = source;
    const checked = await checkInDelivery({ deliveryId: 'delivery', resultArgs: {} });
    assert.equal(checked.delivery.priorityVendor, source === 'MANUAL');
  }
  active = false;
  current = { ...current, goodsType: 'PRIORITY_VENDOR', priorityVendor: true };
  const removed = await checkInDelivery({ deliveryId: 'delivery', resultArgs: {} });
  assert.equal(removed.delivery.goodsType, 'GENERAL_GOODS');
});
