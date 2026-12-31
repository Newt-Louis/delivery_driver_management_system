import { trackAccessSeconds } from '../services/trackAccess';
import { Server as HttpServer } from 'http';
import { Server as SocketServer } from 'socket.io';
import { roleHasUnitOperationScope } from '../domain/permissions';
import { prisma } from '../lib/prisma';
import { AuthSessionError, verifyAccessToken, type SafeAuthUser } from '../services/authSession';
import { getRedis } from '../services/redis';
import { scheduleWaitingBoardRefresh } from '../modules/waitingScreen/waitingBoardRealtime';

let io: SocketServer;

export type SocketScope = {
  businessLocationId?: string;
  unitConfigId?: string;
  unitConfigIds?: string[];
};

type JoinRealtimeScopePayload = SocketScope & {
  dashboard?: boolean;
  waitingScreen?: boolean;
  token?: string;
};

const PING_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes
function uniq(values: Array<string | null | undefined>): string[] {
  return [...new Set(values.filter((v): v is string => Boolean(v)))];
}

export function notifySessionReplaced(sid: string): void {
  const room = `auth:session:${sid}`;
  io?.to(room).emit('auth_session_replaced', sid);
  io?.in(room).disconnectSockets(true);
}

export function initSocket(server: HttpServer): SocketServer {
  io = new SocketServer(server, {
    cors: { origin: '*', methods: ['GET', 'POST'] },
    pingInterval: PING_INTERVAL_MS,
    pingTimeout: 20_000,
  });

  io.on('connection', (socket) => {
    console.log(`Client connected: ${socket.id}`);

    socket.on('auth:watch', async (token: unknown, reply: unknown) => {
      if (typeof token !== 'string' || typeof reply !== 'function') return;
      try {
        const { session } = await verifyAccessToken(token);
        const room = `auth:session:${session.id}`;
        await socket.join(room);
        // Cover a takeover between token verification and joining the notification room.
        const redis = await getRedis();
        if (!await redis.exists(room)) {
          await socket.leave(room);
          reply(await redis.exists(`auth:replaced:${session.id}`) ? 'SessionReplaced' : 'SessionExpired');
          return;
        }
        reply('ok');
      } catch (error) {
        reply(error instanceof AuthSessionError ? error.code : 'Unavailable');
      }
    });

    const trackTimers = new Map<string, NodeJS.Timeout>();
    const pendingJoins = new Map<string, symbol>();
    function leaveTrack(code: string) {
      pendingJoins.delete(code);
      clearTimeout(trackTimers.get(code));
      trackTimers.delete(code);
      void socket.leave(trackRoomName(code));
    }

    socket.on('track:join', async (payload, ack) => {
      const code = typeof payload?.code === 'string' ? payload.code.trim().toUpperCase() : '';
      if (!code || code.length > 64) return;
      const attempt = Symbol();
      pendingJoins.set(code, attempt);
      try {
        const ttl = await trackAccessSeconds(code, payload.token);
        if (!socket.connected || pendingJoins.get(code) !== attempt) return;
        if (!ttl) { if (typeof ack === 'function') ack({ ok: false }); return; }
        await socket.join(trackRoomName(code));
        clearTimeout(trackTimers.get(code));
        trackTimers.set(code, setTimeout(() => leaveTrack(code), ttl * 1000));
        if (typeof ack === 'function') ack({ ok: true });
      } catch { if (typeof ack === 'function') ack({ ok: false }); }
      finally { if (pendingJoins.get(code) === attempt) pendingJoins.delete(code); }
    });
    socket.on('track:leave', (code) => { if (typeof code === 'string') leaveTrack(code.trim().toUpperCase()); });
    socket.on('disconnect', () => { pendingJoins.clear(); trackTimers.forEach(clearTimeout); });

    socket.on('realtime:join', async (
      payload: JoinRealtimeScopePayload,
      ack?: (res: { ok: boolean; rooms?: string[]; error?: string }) => void,
    ) => {
      try {
        let scope: SocketScope;
        if (payload.dashboard) {
          const user = await verifyProtectedSocketPayload(payload);
          socket.data = { ...socket.data, userId: user.id };
          scope = resolveProtectedSocketScope(payload, user);
        } else {
          scope = await validateSocketScope(payload);
        }
        if (!scope.businessLocationId && !scope.unitConfigId && !scope.unitConfigIds?.length) {
          ack?.({ ok: false, error: 'missing_scope' });
          return;
        }

        const rooms = scopedRooms(scope, {
          dashboard: payload.dashboard,
          waitingScreen: payload.waitingScreen,
        });
        leaveRealtimeRooms(socket);
        rooms.forEach((room) => socket.join(room));
        socket.data = { ...socket.data, realtimeRooms: rooms };
        ack?.({ ok: true, rooms });
      } catch {
        ack?.({ ok: false, error: 'invalid_scope' });
      }
    });

    socket.on('realtime:leave', () => {
      leaveRealtimeRooms(socket);
    });

    socket.on('disconnect', () => {
      console.log(`Client disconnected: ${socket.id}`);
    });
  });

  return io;
}

export function getIO(): SocketServer {
  if (!io) throw new Error('Socket.IO not initialized');
  return io;
}

export async function disconnectProtectedSocketsForUser(userId: string): Promise<void> {
  if (!io) return;
  const sockets = await io.fetchSockets();
  for (const socket of sockets) {
    if (socket.data?.userId !== userId) continue;
    socket.emit('auth_scope_changed');
    socket.disconnect(true);
  }
}

async function validateSocketScope(payload: SocketScope): Promise<SocketScope> {
  if (payload.unitConfigId) {
    const unitConfig = await prisma.unitConfig.findUnique({
      where: { id: payload.unitConfigId },
      select: { id: true, businessLocationId: true },
    });
    if (!unitConfig) throw new Error('invalid_unit_config');
    if (payload.businessLocationId && payload.businessLocationId !== unitConfig.businessLocationId) {
      throw new Error('scope_mismatch');
    }
    return { unitConfigId: unitConfig.id, businessLocationId: unitConfig.businessLocationId };
  }

  if (payload.businessLocationId) {
    const location = await prisma.businessLocation.findUnique({
      where: { id: payload.businessLocationId },
      select: { id: true },
    });
    if (!location) throw new Error('invalid_business_location');
    return { businessLocationId: location.id };
  }

  return {};
}

async function verifyProtectedSocketPayload(payload: JoinRealtimeScopePayload): Promise<SafeAuthUser> {
  const token = payload.token?.trim();
  if (!token) throw new Error('missing_socket_token');
  const result = await verifyAccessToken(token);
  return result.user;
}

export function resolveProtectedSocketScope(payload: SocketScope, user: SafeAuthUser): SocketScope {
  const businessLocationId = user.businessLocationId ?? undefined;
  if (!businessLocationId) throw new Error('missing_operational_location');
  if (payload.businessLocationId && payload.businessLocationId !== businessLocationId) {
    throw new Error('scope_mismatch');
  }

  const allowedUnitIds = user.operationUnits
    .filter((unit) => unit.isActive && unit.businessLocationId === businessLocationId)
    .map((unit) => unit.id);

  if (payload.unitConfigId) {
    if (!allowedUnitIds.includes(payload.unitConfigId)) throw new Error('invalid_unit_scope');
    return roleHasUnitOperationScope(user.role)
      ? { unitConfigId: payload.unitConfigId }
      : { businessLocationId, unitConfigId: payload.unitConfigId };
  }

  if (roleHasUnitOperationScope(user.role)) {
    if (allowedUnitIds.length === 0) throw new Error('missing_unit_permissions');
    return { unitConfigIds: allowedUnitIds };
  }

  return { businessLocationId };
}

function leaveRealtimeRooms(socket: { data: Record<string, unknown>; leave: (room: string) => unknown }): void {
  const rooms = Array.isArray(socket.data.realtimeRooms)
    ? socket.data.realtimeRooms.filter((room): room is string => typeof room === 'string')
    : [];
  rooms.forEach((room) => socket.leave(room));
  socket.data = { ...socket.data, realtimeRooms: [] };
}

export function businessLocationRoomName(businessLocationId: string): string {
  return `business-location:${businessLocationId}`;
}

export function unitConfigRoomName(unitConfigId: string): string {
  return `unit-config:${unitConfigId}`;
}

export function dashboardRoomName(businessLocationId: string): string {
  return `dashboard:${businessLocationId}`;
}

export function waitingScreenRoomName(businessLocationId: string): string {
  return `waiting-screen:${businessLocationId}`;
}

function scopedRooms(scope: SocketScope, options: { dashboard?: boolean; waitingScreen?: boolean } = {}): string[] {
  const businessLocationId = scope.businessLocationId ?? undefined;
  return uniq([
    businessLocationId ? businessLocationRoomName(businessLocationId) : null,
    scope.unitConfigId ? unitConfigRoomName(scope.unitConfigId) : null,
    ...(scope.unitConfigIds?.map(unitConfigRoomName) ?? []),
    businessLocationId && options.dashboard ? dashboardRoomName(businessLocationId) : null,
    businessLocationId && options.waitingScreen ? waitingScreenRoomName(businessLocationId) : null,
  ]);
}

function emitScoped(event: string, payload: unknown, scope?: SocketScope): void {
  const rooms = scopedRooms(scope ?? {});
  if (rooms.length === 0) {
    console.warn(`[socket] Skipped ${event}: missing BusinessLocation/UnitConfig scope`);
    return;
  }
  getIO().to(rooms).emit(event, payload);
}

/**
 * `queue_updated` / `slot_updated` are change SIGNALS (Việc 6, decision 6c): payload is only
 * `{ businessLocationId, unitConfigIds, at }`. Clients refetch what they display
 * (dashboard/docks via REST, waiting screen via `waiting_board_updated`). This avoids reloading
 * and broadcasting the whole queue (~114 KB at 300 vehicles) and slot list on every action.
 * Rooms are joinable without login, so never put delivery data here.
 */
export type ChangeSignal = { businessLocationId: string | null; unitConfigIds: string[]; at: string };

function changeSignal(scope?: SocketScope): ChangeSignal {
  const unitConfigIds = [...new Set([scope?.unitConfigId, ...(scope?.unitConfigIds ?? [])].filter((id): id is string => !!id))];
  return { businessLocationId: scope?.businessLocationId ?? null, unitConfigIds, at: new Date().toISOString() };
}

export function emitQueueUpdated(scope?: SocketScope): void {
  emitScoped('queue_updated', changeSignal(scope), scope);
  scheduleWaitingBoardRefresh(scope?.businessLocationId);
}

export function emitDeliveryCalled(data: {
  id: string;
  vehiclePlate: string;
  slotName: string;
  message: string;
  receivingUnit?: string;
  callCount?: number;
  isAutoAssign?: boolean;
  ticketCode?: string;
}, scope?: SocketScope): void {
  emitScoped('delivery_called', data, scope);
}

export function emitSlotUpdated(scope?: SocketScope): void {
  emitScoped('slot_updated', changeSignal(scope), scope);
  scheduleWaitingBoardRefresh(scope?.businessLocationId);
}

/** Waiting-screen TVs only (`waiting-screen:{businessLocationId}` room). */
export function emitToWaitingScreen(businessLocationId: string, event: string, payload: unknown): void {
  getIO().to(waitingScreenRoomName(businessLocationId)).emit(event, payload);
}

export function emitDeliveryCompleted(id: string, scope?: SocketScope): void {
  emitScoped('delivery_completed', { id }, scope);
}

export function trackRoomName(registrationCode: string): string {
  return `track:${registrationCode.trim().toUpperCase()}`;
}
