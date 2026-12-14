const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { after, before, test } = require('node:test');
const bcrypt = require('bcryptjs');
const express = require('express');
const { prisma } = require('../lib/prisma');
const authRoutes = require('../routes/auth').default;
const { getRedis } = require('../services/redis');

let server;
let baseUrl;
let redis;

before(async () => {
  redis = await getRedis();
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRoutes);
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = 'http://127.0.0.1:' + server.address().port + '/api/auth';
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  if (redis) await redis.quit();
  await prisma.$disconnect();
});

for (const count of [2, 10]) {
  test('only one of ' + count + ' competing devices receives a session', async (t) => {
    const password = randomUUID();
    const user = await prisma.user.create({ data: {
      name: 'Login race test', email: randomUUID() + '@example.test',
      passwordHash: await bcrypt.hash(password, 4), role: 'ADMIN_LOC',
    } });
    const index = 'auth:user:' + user.id + ':sessions';
    const markers = [];
    t.after(async () => {
      const ids = await redis.sMembers(index);
      await redis.del([index, 'auth:user:' + user.id + ':profile', ...markers, ...ids.map(id => 'auth:session:' + id)]);
      await prisma.user.delete({ where: { id: user.id } });
    });

    async function login(deviceId, force = false) {
      const response = await fetch(baseUrl + '/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: user.email, password, deviceId, force }),
      });
      return { status: response.status, body: await response.json(), deviceId };
    }

    const attempts = await Promise.all(Array.from({ length: count }, (_, i) => login('device-' + i)));
    const winners = attempts.filter(result => result.status === 200);
    const losers = attempts.filter(result => result.status === 409);
    assert.equal(winners.length, 1);
    assert.equal(losers.length, count - 1);
    const winner = winners[0].body;
    assert.deepEqual(await redis.sMembers(index), [winner.session.id]);
    for (const { body } of losers) {
      assert.equal(body.error, 'ActiveSessionExists');
      assert.equal(body.message, 'Tài khoản này đang đăng nhập ở thiết bị khác.');
      assert.deepEqual(body.activeSessions.map(session => session.id), [winner.session.id]);
      assert.equal(body.token, undefined);
    }
    if (count === 2) {
      markers.push('auth:replaced:' + winner.session.id);
      const takeover = await login(losers[0].deviceId, true);
      assert.equal(takeover.status, 200);
      assert.deepEqual(await redis.sMembers(index), [takeover.body.session.id]);
      const oldSession = await fetch(baseUrl + '/me', { headers: { Authorization: 'Bearer ' + winner.token } });
      assert.equal(oldSession.status, 401);
      assert.equal((await oldSession.json()).error, 'SessionReplaced');
      const sameDevice = await login(losers[0].deviceId);
      assert.equal(sameDevice.status, 200);
      assert.deepEqual(await redis.sMembers(index), [sameDevice.body.session.id]);
    }
  });
}
