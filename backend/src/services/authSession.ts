import { domainError } from '../modules/shared/domainError';
import { randomUUID } from 'node:crypto';
import { Request } from 'express';
import jwt, { JwtPayload, TokenExpiredError } from 'jsonwebtoken';
import { User } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { getAuthSessionConfig, AuthSessionConfig } from './appConfig';
import { getRequestIp } from './staticIpAuth';
import { getRedis } from './redis';
import type { AuthPermissionUnit } from '../domain/permissions';
import { roleHasUnitOperationScope } from '../domain/permissions';
import { getUserUnitPermissionsFromDb } from './unitPermission';

export type SafeAuthUser = {
  id: string;
  email: string;
  role: string;
  name: string;
  unit: string | null;
  businessLocationId: string | null;
  operationUnits: AuthPermissionUnit[];
  manageableUnits: AuthPermissionUnit[];
  unitPermissions: AuthPermissionUnit[];
  capabilities: string[];
};

export type FullAuthSession = SafeAuthUser & {
  ip: string;
  deviceId: string | null;
  deviceName: string | null;
  userAgent: string | null;
  sid: string;
  createdAt: string;
  lastSeenAt: string;
};

export type StoredAuthSession = {
  id: string;
  userId: string;
  deviceId: string | null;
  deviceName: string | null;
  selectedBusinessLocationId?: string | null;
  ip: string;
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  tokenTtlMinutes: number;
  renewGraceMinutes: number;
};

export type AuthJwtPayload = JwtPayload & SafeAuthUser & {
  sub: string;
  sid: string;
  typ: 'access';
};

export type IssuedAuthSession = {
  token: string;
  tokenExpiresAt: string;
  tokenExpiresInSeconds: number;
  session: StoredAuthSession;
  sessionExpiresInSeconds: number;
};

export type AuthRequestInfo = {
  ip: string;
  userAgent: string | null;
};

export class AuthSessionError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

function sessionKey(sessionId: string): string {
  return `auth:session:${sessionId}`;
}

function userSessionsKey(userId: string): string {
  return `auth:user:${userId}:sessions`;
}

function userProfileKey(userId: string): string {
  return `auth:user:${userId}:profile`;
}

function jwtSecret(): string {
  return process.env.JWT_SECRET ?? 'fallback-secret';
}

function secondsUntil(isoDate: string): number {
  return Math.max(1, Math.ceil((new Date(isoDate).getTime() - Date.now()) / 1000));
}

function sessionWindowSeconds(config: AuthSessionConfig): number {
  return (config.tokenTtlMinutes + config.renewGraceMinutes) * 60;
}

export function userPayload(user: Pick<User, 'id' | 'name' | 'email' | 'role' | 'unit' | 'businessLocationId'>): SafeAuthUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    unit: user.unit,
    businessLocationId: user.businessLocationId,
    operationUnits: [],
    manageableUnits: [],
    unitPermissions: [],
    capabilities: [],
  };
}

async function buildSafeAuthUser(user: Pick<User, 'id' | 'name' | 'email' | 'role' | 'unit' | 'businessLocationId'>): Promise<SafeAuthUser> {
  const base = userPayload(user);
  const operationUnits = roleHasUnitOperationScope(user.role)
    ? await getUserUnitPermissionsFromDb(user.id)
    : [];
  const manageableUnits = user.role === 'ADMIN_LOC' && user.businessLocationId
    ? await prisma.unitConfig.findMany({
        where: { businessLocationId: user.businessLocationId, isActive: true },
        select: { id: true, unit: true, displayName: true, shortName: true, icon: true, businessLocationId: true, isActive: true },
        orderBy: { unit: 'asc' },
      }).then((rows) => rows.map((unit) => ({
        id: unit.id,
        unit: unit.unit,
        code: unit.unit,
        displayName: unit.displayName,
        shortName: unit.shortName,
        icon: unit.icon,
        businessLocationId: unit.businessLocationId,
        isActive: unit.isActive,
      })))
    : operationUnits;

  return {
    ...base,
    operationUnits,
    manageableUnits,
    unitPermissions: operationUnits,
    capabilities: [],
  };
}

function mapPermissionUnit(unit: {
  id: string;
  unit: string;
  displayName: string;
  shortName: string;
  icon: string | null;
  businessLocationId: string;
  isActive: boolean;
}): AuthPermissionUnit {
  return {
    id: unit.id,
    unit: unit.unit,
    code: unit.unit,
    displayName: unit.displayName,
    shortName: unit.shortName,
    icon: unit.icon,
    businessLocationId: unit.businessLocationId,
    isActive: unit.isActive,
  };
}

async function applySessionOperationalScope(user: SafeAuthUser, session: StoredAuthSession): Promise<SafeAuthUser> {
  if (user.role !== 'SUPERADMIN') return user;

  const selectedBusinessLocationId = session.selectedBusinessLocationId ?? null;
  if (!selectedBusinessLocationId) {
    return {
      ...user,
      businessLocationId: null,
      operationUnits: [],
      manageableUnits: [],
      unitPermissions: [],
    };
  }

  const location = await prisma.businessLocation.findFirst({
    where: { id: selectedBusinessLocationId, isActive: true },
    select: { id: true },
  });

  if (!location) {
    return {
      ...user,
      businessLocationId: null,
      operationUnits: [],
      manageableUnits: [],
      unitPermissions: [],
    };
  }

  const units = await prisma.unitConfig.findMany({
    where: { businessLocationId: location.id, isActive: true },
    select: { id: true, unit: true, displayName: true, shortName: true, icon: true, businessLocationId: true, isActive: true },
    orderBy: { unit: 'asc' },
  }).then((rows) => rows.map(mapPermissionUnit));

  return {
    ...user,
    businessLocationId: location.id,
    operationUnits: units,
    manageableUnits: units,
    unitPermissions: units,
  };
}

function signToken(user: SafeAuthUser, sessionId: string, config: AuthSessionConfig): { token: string; expiresAt: string; expiresInSeconds: number } {
  const expiresInSeconds = config.tokenTtlMinutes * 60;
  const expiresAt = new Date(Date.now() + expiresInSeconds * 1000).toISOString();
  const payload: AuthJwtPayload = {
    ...user,
    sub: user.id,
    sid: sessionId,
    typ: 'access',
  };
  return {
    token: jwt.sign(payload, jwtSecret(), { expiresIn: expiresInSeconds }),
    expiresAt,
    expiresInSeconds,
  };
}

function parseSession(raw: string | null): StoredAuthSession | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredAuthSession;
  } catch {
    return null;
  }
}

function parseCachedAuthUser(raw: string | null): SafeAuthUser | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed?.id || !parsed?.email || !parsed?.role) return null;
    const operationUnits = parsed.operationUnits ?? parsed.unitPermissions ?? [];
    return {
      id: parsed.id,
      email: parsed.email,
      role: parsed.role,
      name: parsed.name,
      unit: parsed.unit ?? null,
      businessLocationId: parsed.businessLocationId ?? null,
      operationUnits,
      manageableUnits: parsed.manageableUnits ?? operationUnits,
      unitPermissions: operationUnits,
      capabilities: parsed.capabilities ?? [],
    };
  } catch {
    return null;
  }
}

async function readSession(sessionId: string): Promise<StoredAuthSession | null> {
  const redis = await getRedis();
  return parseSession(await redis.get(sessionKey(sessionId)));
}

async function inactiveSessionError(sid: string): Promise<AuthSessionError> {
  const redis = await getRedis();
  return await redis.exists(`auth:replaced:${sid}`)
    ? new AuthSessionError(401, 'SessionReplaced', 'Đã đăng nhập ở thiết bị khác')
    : new AuthSessionError(401, 'SessionExpired', 'Phiên đăng nhập đã hết hạn.');
}

async function updateSession(session: StoredAuthSession): Promise<void> {
  const redis = await getRedis();
  // A request already in flight must never recreate a revoked session.
  if (!await redis.set(sessionKey(session.id), JSON.stringify(session), { XX: true, EX: secondsUntil(session.expiresAt) })) {
    throw await inactiveSessionError(session.id);
  }
}

function cachedProfile(user: SafeAuthUser, session?: StoredAuthSession): FullAuthSession {
  return {
    ...user,
    ip: session?.ip ?? '',
    deviceId: session?.deviceId ?? null,
    deviceName: session?.deviceName ?? null,
    userAgent: session?.userAgent ?? null,
    sid: session?.id ?? '',
    createdAt: session?.createdAt ?? new Date().toISOString(),
    lastSeenAt: session?.lastSeenAt ?? new Date().toISOString(),
  };
}

async function writeAuthUserCache(user: SafeAuthUser, session?: StoredAuthSession): Promise<void> {
  const redis = await getRedis();
  await redis.set(userProfileKey(user.id), JSON.stringify(cachedProfile(user, session)));
}

async function readAuthUserCache(userId: string): Promise<SafeAuthUser | null> {
  const redis = await getRedis();
  return parseCachedAuthUser(await redis.get(userProfileKey(userId)));
}

export async function invalidateAuthUserCache(userId: string): Promise<void> {
  const redis = await getRedis();
  await redis.del(userProfileKey(userId));
}

export async function refreshAuthUserCache(userId: string): Promise<SafeAuthUser | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      unit: true,
      businessLocationId: true,
      isActive: true,
      deletedAt: true,
    },
  });

  if (!user || !user.isActive || user.deletedAt) {
    await invalidateAuthUserCache(userId);
    return null;
  }

  const safeUser = await buildSafeAuthUser(user);
  await writeAuthUserCache(safeUser);
  return safeUser;
}

export async function getActiveUserSessions(userId: string): Promise<StoredAuthSession[]> {
  const redis = await getRedis();
  const ids = await redis.sMembers(userSessionsKey(userId));
  const sessions: StoredAuthSession[] = [];
  const now = Date.now();

  for (const id of ids) {
    const session = await readSession(id);
    if (!session || new Date(session.expiresAt).getTime() <= now) {
      await redis.sRem(userSessionsKey(userId), id);
      continue;
    }
    sessions.push(session);
  }

  return sessions.sort((a, b) => new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime());
}

export async function revokeSession(sessionId: string): Promise<void> {
  const redis = await getRedis();
  const session = await readSession(sessionId);
  await redis.del(sessionKey(sessionId));
  if (session) await redis.sRem(userSessionsKey(session.userId), sessionId);
}

export async function revokeUserSessions(userId: string, predicate?: (session: StoredAuthSession) => boolean): Promise<void> {
  const sessions = await getActiveUserSessions(userId);
  for (const session of sessions) {
    if (!predicate || predicate(session)) await revokeSession(session.id);
  }
}

export function sanitizeSession(session: StoredAuthSession) {
  return {
    id: session.id,
    deviceId: session.deviceId,
    deviceName: session.deviceName,
    selectedBusinessLocationId: session.selectedBusinessLocationId ?? null,
    ip: session.ip,
    userAgent: session.userAgent,
    lastSeenAt: session.lastSeenAt,
    expiresAt: session.expiresAt,
  };
}

// Redis serializes admission for all backend instances sharing this session store.
const admitSession = `
  local index, newKey, profileKey = KEYS[1], KEYS[2], KEYS[3]
  local rawSession, ttl, now, policy, profile = unpack(ARGV)
  local nextSession = cjson.decode(rawSession)
  local conflicts, activeIds, replacedIds = {}, {}, {}

  if policy ~= 'multiple' then
    for _, sid in ipairs(redis.call('SMEMBERS', index)) do
      local raw = redis.call('GET', 'auth:session:' .. sid)
      local valid, old = pcall(cjson.decode, raw or '')
      if valid and type(old) == 'table' and old.userId == nextSession.userId
          and type(old.expiresAt) == 'string' and old.expiresAt > now then
        table.insert(activeIds, sid)
        if not old.deviceId or old.deviceId == cjson.null or old.deviceId ~= nextSession.deviceId then
          table.insert(conflicts, raw)
          table.insert(replacedIds, sid)
        end
      else
        redis.call('SREM', index, sid)
      end
    end

    if policy ~= 'force' and #conflicts > 0 then
      return {'conflict', conflicts}
    end
    for _, sid in ipairs(replacedIds) do
      local remaining = redis.call('PTTL', 'auth:session:' .. sid)
      -- Older sessions can lack a Redis TTL but still have an application expiry.
      if remaining < 0 then remaining = tonumber(ttl) * 1000 end
      redis.call('SET', 'auth:replaced:' .. sid, '1', 'PX', math.max(1, remaining))
    end
    for _, sid in ipairs(activeIds) do
      redis.call('DEL', 'auth:session:' .. sid)
      redis.call('SREM', index, sid)
    end
  end

  redis.call('SET', newKey, rawSession, 'EX', ttl)
  redis.call('SADD', index, nextSession.id)
  redis.call('SET', profileKey, profile)
  return {'created', replacedIds}
`;

export async function createAuthSession(args: {
  user: Pick<User, 'id' | 'name' | 'email' | 'role' | 'unit' | 'businessLocationId'>;
  force?: boolean;
  req?: Request;
  requestInfo?: AuthRequestInfo;
  deviceId?: string | null;
  deviceName?: string | null;
}): Promise<IssuedAuthSession & { replacedSessionIds: string[] }> {
  const config = await getAuthSessionConfig();
  const now = new Date();
  const requestInfo = args.requestInfo ?? {
    ip: args.req ? getRequestIp(args.req, true) : '',
    userAgent: args.req && typeof args.req.headers['user-agent'] === 'string' ? args.req.headers['user-agent'] : null,
  };
  const session: StoredAuthSession = {
    id: randomUUID(),
    userId: args.user.id,
    deviceId: args.deviceId?.trim() || null,
    deviceName: args.deviceName?.trim().slice(0, 120) || null,
    selectedBusinessLocationId: null,
    ip: requestInfo.ip,
    userAgent: requestInfo.userAgent,
    createdAt: now.toISOString(),
    lastSeenAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + sessionWindowSeconds(config) * 1000).toISOString(),
    tokenTtlMinutes: config.tokenTtlMinutes,
    renewGraceMinutes: config.renewGraceMinutes,
  };
  const safeUser = await buildSafeAuthUser(args.user);
  const token = signToken(safeUser, session.id, config);
  const redis = await getRedis();
  const policy = config.singleSessionPerUser ? (args.force ? 'force' : 'single') : 'multiple';
  const [status, rows] = await redis.eval(admitSession, {
    keys: [userSessionsKey(session.userId), sessionKey(session.id), userProfileKey(session.userId)],
    arguments: [
      JSON.stringify(session), String(secondsUntil(session.expiresAt)), new Date().toISOString(),
      policy, JSON.stringify(cachedProfile(safeUser, session)),
    ],
  }) as ['conflict' | 'created', string[]];

  if (status === 'conflict') {
    const conflicts = rows.map((raw) => JSON.parse(raw) as StoredAuthSession);
    conflicts.sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
    throw domainError.conflict('Tài khoản này đang đăng nhập ở thiết bị khác.', 'ActiveSessionExists', {
      activeSessions: conflicts.map(sanitizeSession),
    });
  }
  return {
    replacedSessionIds: rows,
    token: token.token,
    tokenExpiresAt: token.expiresAt,
    tokenExpiresInSeconds: token.expiresInSeconds,
    session,
    sessionExpiresInSeconds: secondsUntil(session.expiresAt),
  };
}

function verifyJwt(token: string, ignoreExpiration = false): AuthJwtPayload {
  try {
    const payload = jwt.verify(token, jwtSecret(), { ignoreExpiration }) as AuthJwtPayload;
    if (!payload?.sid || !payload?.sub) {
      throw new AuthSessionError(401, 'InvalidToken', 'Token không hợp lệ.');
    }
    return payload;
  } catch (error) {
    if (error instanceof AuthSessionError) throw error;
    if (error instanceof TokenExpiredError) {
      throw new AuthSessionError(401, 'TokenExpired', 'Token đã hết hạn.');
    }
    throw new AuthSessionError(401, 'InvalidToken', 'Token không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.');
  }
}

async function resolveActiveSessionAndUser(payload: AuthJwtPayload): Promise<{ user: SafeAuthUser; session: StoredAuthSession }> {
  const session = await readSession(payload.sid);

  if (!session || session.userId !== payload.sub || Date.parse(session.expiresAt) <= Date.now()) {
    throw await inactiveSessionError(payload.sid);
  }

  const user = await readAuthUserCache(session.userId) ?? await refreshAuthUserCache(session.userId);
  if (!user) {
    await revokeSession(session.id);
    throw new AuthSessionError(401, 'UserInactive', 'Phiên đăng nhập không còn hợp lệ. Vui lòng đăng nhập lại.');
  }

  const touchedSession = { ...session, lastSeenAt: new Date().toISOString() };
  await updateSession(touchedSession);
  await writeAuthUserCache(user, touchedSession);
  return { user: await applySessionOperationalScope(user, touchedSession), session: touchedSession };
}

export async function setSuperadminOperationalBusinessLocation(
  user: SafeAuthUser,
  session: StoredAuthSession | null | undefined,
  businessLocationId: string,
): Promise<{ user: SafeAuthUser; session: StoredAuthSession }> {
  if (user.role !== 'SUPERADMIN') {
    throw new AuthSessionError(403, 'Forbidden', 'Chỉ tài khoản Superadmin được chuyển khu vực vận hành.');
  }
  if (!session) {
    throw new AuthSessionError(401, 'SessionMissing', 'Phiên đăng nhập không còn hợp lệ.');
  }

  const location = await prisma.businessLocation.findFirst({
    where: { id: businessLocationId, isActive: true },
    select: { id: true },
  });
  if (!location) {
    throw new AuthSessionError(404, 'BusinessLocationNotFound', 'BusinessLocation không tồn tại hoặc đã bị tắt.');
  }

  const nextSession: StoredAuthSession = {
    ...session,
    selectedBusinessLocationId: location.id,
    lastSeenAt: new Date().toISOString(),
  };
  await updateSession(nextSession);

  const baseUser = await refreshAuthUserCache(user.id) ?? user;
  return {
    user: await applySessionOperationalScope(baseUser, nextSession),
    session: nextSession,
  };
}

export async function verifyAccessToken(token: string): Promise<{ user: SafeAuthUser; session: StoredAuthSession }> {
  const payload = verifyJwt(token);
  return resolveActiveSessionAndUser(payload);
}

export async function renewAccessToken(token: string): Promise<{ user: SafeAuthUser; issued: IssuedAuthSession }> {
  const payload = verifyJwt(token, true);
  const { user, session } = await resolveActiveSessionAndUser(payload);
  const config = await getAuthSessionConfig();
  const now = new Date();
  const renewedSession: StoredAuthSession = {
    ...session,
    lastSeenAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + sessionWindowSeconds(config) * 1000).toISOString(),
    tokenTtlMinutes: config.tokenTtlMinutes,
    renewGraceMinutes: config.renewGraceMinutes,
  };
  await updateSession(renewedSession);
  const signed = signToken(user, renewedSession.id, config);
  return {
    user,
    issued: {
      token: signed.token,
      tokenExpiresAt: signed.expiresAt,
      tokenExpiresInSeconds: signed.expiresInSeconds,
      session: renewedSession,
      sessionExpiresInSeconds: secondsUntil(renewedSession.expiresAt),
    },
  };
}

export function authResponse(user: SafeAuthUser, issued: IssuedAuthSession) {
  return {
    token: issued.token,
    user,
    expiresAt: issued.tokenExpiresAt,
    expiresInSeconds: issued.tokenExpiresInSeconds,
    session: {
      ...sanitizeSession(issued.session),
      expiresInSeconds: issued.sessionExpiresInSeconds,
    },
  };
}
