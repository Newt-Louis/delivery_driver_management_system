import { randomBytes } from 'node:crypto';
import { getRateLimitRedis } from './rateLimitRedis';

export async function issueTrackAccess(code: string) {
  const token = randomBytes(32).toString('hex');
  await getRateLimitRedis().set(`track-access:${token}`, code, { EX: 86400 });
  return token;
}

export async function trackAccessSeconds(code: string, token: unknown) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return 0;
  const key = `track-access:${token}`;
  const [boundCode, ttl] = await getRateLimitRedis().multi().get(key).ttl(key).exec();
  return boundCode === code ? Math.max(0, Number(ttl)) : 0;
}
