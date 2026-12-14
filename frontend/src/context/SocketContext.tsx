import { createContext, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { io, Socket } from 'socket.io-client';
import api, { handleSessionReplaced } from '../lib/api';
import { getAuthToken, tokenSessionId } from '../lib/authCookies';
import { useAuth } from './AuthContext';
import { usePublicBusinessLocation } from './PublicBusinessLocationContext';

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL ?? '';

const SocketContext = createContext<Socket | null>(null);
export type RealtimeScope = { businessLocationId?: string; unitConfigId?: string };
const RealtimeScopeContext = createContext<RealtimeScope>({});

function screenFlags(pathname: string) {
  return {
    dashboard: pathname.startsWith('/dashboard') || pathname.startsWith('/docks'),
    waitingScreen: pathname.startsWith('/waiting-screen'),
  };
}

async function resolveRealtimeScope(
  pathname: string,
  search: string,
  authenticatedBusinessLocationId?: string,
  publicBusinessLocationId?: string | null,
): Promise<RealtimeScope> {
  const params = new URLSearchParams(search);
  const businessLocationId = params.get('businessLocationId') ?? params.get('locationId') ?? undefined;
  const unitConfigId = params.get('unitConfigId') ?? undefined;
  const flags = screenFlags(pathname);

  if (flags.dashboard) {
    return { businessLocationId: authenticatedBusinessLocationId, unitConfigId };
  }
  if (flags.waitingScreen) {
    return publicBusinessLocationId
      ? { businessLocationId: publicBusinessLocationId }
      : { businessLocationId, unitConfigId };
  }
  if (businessLocationId || unitConfigId) return { businessLocationId, unitConfigId };
  return {};
}

export function SocketProvider({ children }: { children: ReactNode }) {
  const socketRef = useRef<Socket | null>(null);
  const location = useLocation();
  const { user, logout, isLoading: isAuthLoading } = useAuth();
  const { selectedBusinessLocationId } = usePublicBusinessLocation();
  const [scope, setScope] = useState<RealtimeScope>({});

  if (!socketRef.current) {
    socketRef.current = io(SOCKET_URL, {
      transports: ['websocket', 'polling'],
      autoConnect: false,
      auth: { token: getAuthToken() ?? undefined },
    });
  }

  useEffect(() => {
    const socket = socketRef.current!;
    let active = true;
    function watchSession(retry = true) {
      const token = getAuthToken();
      if (!user?.id || !token) return;
      socket.emit('auth:watch', token, async (status: string) => {
        if (!active) return;
        if (status === 'SessionReplaced') handleSessionReplaced(tokenSessionId(token));
        if (retry && (status === 'TokenExpired' || status === 'SessionExpired')) {
          try {
            await api.get('/api/auth/me');
            if (active) watchSession(false);
          } catch { /* API interceptor handles expired sessions. */ }
        }
      });
    }
    const onConnect = () => watchSession();
    socket.on('connect', onConnect);
    socket.on('auth_session_replaced', handleSessionReplaced);
    socket.connect();
    return () => {
      active = false;
      socket.off('connect', onConnect);
      socket.off('auth_session_replaced', handleSessionReplaced);
      socket.disconnect();
    };
  }, [user?.id]);

  useEffect(() => {
    const socket = socketRef.current!;
    const handleScopeChanged = () => { void logout(); };
    socket.on('auth_scope_changed', handleScopeChanged);
    return () => {
      socket.off('auth_scope_changed', handleScopeChanged);
    };
  }, [logout]);

  useEffect(() => {
    const socket = socketRef.current!;
    let cancelled = false;
    let joinedPayload: (RealtimeScope & ReturnType<typeof screenFlags> & { token?: string }) | null = null;

    async function joinScope() {
      try {
        const flags = screenFlags(location.pathname);
        if (flags.dashboard && isAuthLoading) return;

        const nextScope = await resolveRealtimeScope(
          location.pathname,
          location.search,
          user?.businessLocationId ?? undefined,
          selectedBusinessLocationId,
        );
        if (cancelled) return;
        setScope(nextScope);
        if (!nextScope.businessLocationId && !nextScope.unitConfigId) return;

        joinedPayload = {
          ...nextScope,
          ...flags,
          ...(flags.dashboard ? { token: getAuthToken() ?? undefined } : {}),
        };
        if (socket.connected) onConnect();
        else socket.connect();
      } catch {
        if (!cancelled) setScope({});
      }
    }

    joinScope();

    // Socket.IO emits connect both initially and after a reconnect.
    function onConnect() {
      if (!cancelled && joinedPayload) {
        socket.auth = { token: getAuthToken() ?? undefined };
        socket.emit('realtime:join', joinedPayload);
      }
    }
    socket.on('connect', onConnect);

    return () => {
      cancelled = true;
      socket.off('connect', onConnect);
      if (joinedPayload) socket.emit('realtime:leave', joinedPayload);
    };
  }, [isAuthLoading, location.pathname, location.search, selectedBusinessLocationId, user?.businessLocationId]);

  return (
    <SocketContext.Provider value={socketRef.current}>
      <RealtimeScopeContext.Provider value={scope}>
        {children}
      </RealtimeScopeContext.Provider>
    </SocketContext.Provider>
  );
}

export function useSocket(): Socket {
  const ctx = useContext(SocketContext);
  if (!ctx) throw new Error('useSocket must be used within SocketProvider');
  return ctx;
}

export function useRealtimeScope(): RealtimeScope {
  return useContext(RealtimeScopeContext);
}
