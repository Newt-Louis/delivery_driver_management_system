const assert = require('node:assert/strict');
const test = require('node:test');
const express = require('express');

function replaceModule(t, path, exports) {
  const id = require.resolve(path);
  const previous = require.cache[id];
  require.cache[id] = { id, filename: id, loaded: true, exports };
  t.after(() => {
    if (previous) require.cache[id] = previous;
    else delete require.cache[id];
  });
}

test('RECEIVING route permissions, including list scope', async (t) => {
  const auth = require('../middleware/auth.ts');
  const unit = { id: 'a', isActive: true, businessLocationId: 'loc' };
  const user = { role: 'RECEIVING', businessLocationId: 'loc', operationUnits: [unit] };
  replaceModule(t, '../middleware/auth.ts', {
    ...auth,
    authenticate(req, _res, next) { req.user = user; next(); },
  });
  replaceModule(t, '../modules/deliveries/deliveryService.ts', {
    startReceiving: async () => ({ status: 'RECEIVING' }),
    complete: async () => ({ success: true }),
    listDeliveries: async ({ scope }) => scope.unitConfigIds,
  });
  const app = express();
  for (const group of ['auth', 'analytics', 'reports', 'slots', 'deliveries']) {
    app.use('/' + group, require('../routes/' + group + '.ts').default);
  }
  const server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  for (const [method, path] of [
    ['PATCH', '/deliveries/d/call'], ['PATCH', '/deliveries/d/cancel'],
    ['GET', '/slots'], ['GET', '/slots/all'], ['PATCH', '/slots/s/status'],
    ['POST', '/slots/s/reconcile'], ['PATCH', '/slots/s/assign'],
    ['GET', '/analytics/receiving-times'], ['GET', '/reports/overview'],
    ['POST', '/deliveries/auto-dispatch/A'], ['GET', '/deliveries/d/borrowable-slots'],
  ]) {
    assert.equal((await fetch(base + path, { method })).status, 403, path);
  }
  for (const action of ['start-receiving', 'complete']) {
    assert.equal((await fetch(base + '/deliveries/d/' + action, { method: 'PATCH' })).status, 200, action);
  }
  assert.deepEqual(await (await fetch(base + '/deliveries')).json(), ['a']);
  for (const page of ['dashboard', 'docks', 'receiving-times', 'reports', 'histories', 'backoffice', 'superadmin', 'check-in']) {
    const response = await fetch(base + '/auth/staff-page', { headers: { 'X-Staff-Page': page } });
    assert.equal(response.status, page === 'dashboard' ? 204 : 403, page);
  }
  user.operationUnits = [];
  assert.deepEqual(await (await fetch(base + '/deliveries')).json(), []);
});

test('receiving staff can complete only after receiving has started', async (t) => {
  let delivery;
  const events = [];
  const slot = { id: 's', assignedUnit: 'A', isActive: true, status: 'OCCUPIED', zone: { unitConfig: { businessLocationId: 'loc' } } };
  const tx = {
    $queryRaw: async () => [{ id: 'd' }],
    deliveryRegistration: {
      findUnique: async () => delivery,
      update: async ({ data }) => (delivery = { ...delivery, ...data }),
      count: async () => 1,
      findMany: async () => [],
    },
    slot: { findUnique: async () => slot, update: async () => slot },
    unitConfig: { findUnique: async () => ({ businessLocationId: 'loc' }) },
  };
  replaceModule(t, '../lib/prisma.ts', { prisma: { $transaction: fn => fn(tx) } });
  replaceModule(t, '../modules/history/historyService.ts', { recordDeliveryEvent: async (_, event) => events.push(event.eventType) });
  const { completeDelivery } = require('../services/deliveryLifecycle.ts');
  for (const status of ['REGISTERED', 'WAITING', 'CALLED', 'RECEIVING']) {
    delivery = { id: 'd', status, assignedSlotId: 's', receivingUnit: 'A', unitConfigId: 'a' };
    const result = await completeDelivery('d', {}, { requireReceiving: true });
    assert.equal(result.outcome, status === 'RECEIVING' ? 'completed' : 'invalid_status');
  }
  assert.deepEqual(events, ['COMPLETED']);
});
