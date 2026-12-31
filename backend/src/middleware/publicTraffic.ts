import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { asyncHandler } from '../lib/asyncHandler';
import { getRateLimitRedis } from '../services/rateLimitRedis';
import { sendTooManyRequests } from './checkInRateLimit';

function device(req: Request, res: Response) {
  const match = /(?:^|;\s*)dqm_public_device=([a-f0-9-]{36})(?:;|$)/.exec(req.headers.cookie ?? '');
  if (match) return match[1];
  const id = randomUUID();
  res.cookie('dqm_public_device', id, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 86400_000 });
  return id;
}

const consume = `
  local n = redis.call('INCR', KEYS[1])
  if n == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
  if n > tonumber(ARGV[2]) then return redis.call('PTTL', KEYS[1]) end
  return 0`;

export function publicTraffic(name: string, limit: number, windowMs = 60_000, failure?: { perTrip: boolean; limit: number }) {
  return asyncHandler(async (req, res, next) => {
    const id = device(req, res);
    const counters: [string, number][] = [[`ip:${req.ip}`, Math.max(180, limit * 10)], [`device:${id}`, limit]];
    const scope = failure?.perTrip ? String(req.params.code).slice(0, 64).toUpperCase() : 'all';
    const failureKey = `rl:${name}:fail:${id}:${scope}`;
    try {
      if (failure) {
        const client = getRateLimitRedis();
        const [failures, ttl] = await client.multi().get(failureKey).pTTL(failureKey).exec();
        if (Number(failures) >= failure.limit && Number(ttl) > 0) { sendTooManyRequests(res, Number(ttl)); return; }
        res.locals.recordLookupFailure = () => client.eval(consume, {
          keys: [failureKey], arguments: ['600000', String(failure.limit)],
        });
      }
      for (const [key, max] of counters) {
        const wait = Number(await getRateLimitRedis().eval(consume, { keys: [`rl:${name}:${key}`], arguments: [String(windowMs), String(max)] }));
        if (wait > 0) { sendTooManyRequests(res, wait); return; }
      }
    } catch {
      res.status(503).json({ message: 'Chưa thể xử lý yêu cầu. Vui lòng thử lại sau.' });
      return;
    }
    next();
  });
}
