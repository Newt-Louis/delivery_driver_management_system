import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Modal, Result, Space, Typography, type GetRef } from 'antd';
import { CheckCircleOutlined, NotificationOutlined } from '@ant-design/icons';
import { useSocket } from '../../context/SocketContext';
import api from '../../lib/api';
import { retainTrackRoom } from '../../lib/trackRoom';
import { playChimeWithCtx, playRepeatingChimeWithCtx } from '../../lib/chime';
import { getPushPlatformSupport } from '../../lib/platform';
import { registerAppServiceWorker, urlBase64ToUint8Array } from '../../lib/pwa';
import { removeDeliverySession, saveDeliverySession } from '../../lib/session';
import { fetchDeliveryByCode, fetchVapidKey, postPushSubscription } from '../track/api';
import { buzz, ensureAudio, isDeviceAudioReady, prepareDriverAudio } from './audio';
import type { TrackDelivery } from '../track/types';
import { acceptsNotice, FOLLOW_CHANGED, FOLLOW_KEY, noticeFromDelivery, pendingPushDetaches, readFollowedTrip, savePendingPushDetaches, TERMINAL_STATUSES, writeFollowedTrip, type DriverNotice, type FollowCandidate, type FollowedTrip } from './model';

interface NotificationsContextValue {
  enableNotifications: () => void;
  follow: (delivery: FollowCandidate) => void;
}
const Context = createContext<NotificationsContextValue | null>(null);

export function DriverNotificationsProvider({ children }: { children: ReactNode }) {
  const socket = useSocket();
  const [followed, setFollowed] = useState(readFollowedTrip);
  useEffect(() => {
    try { localStorage.removeItem('dqm_followed_trip_v1'); } catch { /* Storage disabled. */ }
  }, []);
  const current = useRef(followed);
  const [notice, setNotice] = useState<DriverNotice | null>(null);
  const stopSound = useRef<(() => void) | null>(null);
  const dismissNoticeButton = useRef<GetRef<typeof Button>>(null);
  const pushQueue = useRef<Promise<void>>(Promise.resolve());
  const pendingDetach = useRef(new Set(pendingPushDetaches()));
  const silence = useCallback(() => {
    stopSound.current?.();
    stopSound.current = null;
    buzz([]);
  }, []);

  const commit = useCallback((next: FollowedTrip | null) => {
    current.current = next;
    setFollowed(next);
    writeFollowedTrip(next);
  }, []);

  // A restored trip survives a reload, but its AudioContext does not. Prepare
  // audio on a real gesture anywhere in the app without requesting push rights.
  useEffect(() => {
    const prepareAudio = (event: Event) => {
      if (event.isTrusted && current.current) prepareDriverAudio();
    };
    document.addEventListener('touchstart', prepareAudio, { passive: true });
    document.addEventListener('click', prepareAudio);
    document.addEventListener('keydown', prepareAudio);
    return () => {
      document.removeEventListener('touchstart', prepareAudio);
      document.removeEventListener('click', prepareAudio);
      document.removeEventListener('keydown', prepareAudio);
    };
  }, []);

  const removePushBinding = useCallback(async (code: string) => {
    const registration = await navigator.serviceWorker?.getRegistration();
    const sub = await registration?.pushManager?.getSubscription();
    if (sub) await api.delete('/api/push/unsubscribe', { data: { endpoint: sub.endpoint, deliveryCode: code } });
  }, []);

  const detachPush = useCallback((code: string) => {
    pendingDetach.current.add(code);
    savePendingPushDetaches(pendingDetach.current);
    const run = async () => {
      // A stopped trip may already have been explicitly followed again.
      if (current.current?.code !== code) await removePushBinding(code);
      pendingDetach.current.delete(code);
      savePendingPushDetaches(pendingDetach.current);
    };
    pushQueue.current = pushQueue.current.then(run, run);
    return pushQueue.current;
  }, [removePushBinding]);

  useEffect(() => {
    const retry = () => {
      for (const code of pendingDetach.current) void detachPush(code).catch(() => {});
    };
    retry();
    window.addEventListener('online', retry);
    window.addEventListener('focus', retry);
    return () => { window.removeEventListener('online', retry); window.removeEventListener('focus', retry); };
  }, [detachPush]);

  const stopFollowing = useCallback(() => {
    const previous = current.current;
    silence();
    setNotice(null);
    commit(null);
    if (previous) void detachPush(previous.code).catch(() => {});
  }, [commit, detachPush, silence]);

  const connectPush = useCallback((code: string) => {
    const isSelected = () => {
      const stored = readFollowedTrip();
      return current.current?.code === code && (!stored || stored.code === code);
    };
    const bind = async () => {
      if (!isSelected() || !getPushPlatformSupport().supported || Notification.permission !== 'granted') return;
      try {
        const { publicKey } = await fetchVapidKey();
        const reg = await registerAppServiceWorker();
        if (!reg || !publicKey) throw new Error('push-unavailable');
        if (!reg.active) {
          let timer: ReturnType<typeof setTimeout> | undefined;
          try {
            await Promise.race([navigator.serviceWorker.ready, new Promise<never>((_, reject) => {
              timer = setTimeout(() => reject(new Error('service-worker-not-ready')), 10_000);
            })]);
          } finally { clearTimeout(timer); }
        }
        let sub = await reg.pushManager.getSubscription();
        if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) });
        if (!isSelected()) return;
        await postPushSubscription(sub.toJSON(), code);
        if (!isSelected()) { await removePushBinding(code); return; }
        pendingDetach.current.delete(code);
        savePendingPushDetaches(pendingDetach.current);
      } catch { /* Retry on reconnect or visibility change. */ }
    };
    // All tabs share the same push endpoint. Serialize their server upserts.
    const run = async () => {
      if (navigator.locks) await navigator.locks.request('dqm-trip-push-binding', bind);
      else await bind();
    };
    pushQueue.current = pushQueue.current.then(run, run);
    return pushQueue.current.catch(() => {});
  }, [removePushBinding]);

  const enableNotifications = useCallback(() => {
    prepareDriverAudio();
    if (!getPushPlatformSupport().supported || Notification.permission !== 'default') return;
    try {
      void Notification.requestPermission().then(permission => {
        if (permission === 'granted' && current.current) void connectPush(current.current.code);
      }).catch(() => {});
    } catch { /* Device permissions are optional for registration. */ }
  }, [connectPush]);

  const follow = useCallback((delivery: FollowCandidate) => {
    const previous = current.current;
    if (TERMINAL_STATUSES.has(delivery.status) || previous?.code === delivery.registrationCode) return;
    silence();
    setNotice(null);
    commit({ code: delivery.registrationCode, plate: delivery.vehiclePlate, status: delivery.status, seen: [], lastEventAt: '' });
    if (previous) void detachPush(previous.code).catch(() => {});
    saveDeliverySession(delivery.registrationCode);
  }, [commit, detachPush, silence]);

  const receive = useCallback((incoming: DriverNotice) => {
    // The focused app owns the foreground alert. Other tabs catch up on focus;
    // background notification delivery belongs to the service worker.
    if (document.visibilityState !== 'visible' || !document.hasFocus()) return;
    const trip = current.current;
    if (!trip || !incoming || typeof incoming.eventId !== 'string' || typeof incoming.status !== 'string' || !acceptsNotice(trip, incoming)) return;
    const persisted = readFollowedTrip();
    if (persisted && (persisted.code !== trip.code || persisted.seen.includes(incoming.eventId))) return;
    const terminal = TERMINAL_STATUSES.has(incoming.status);
    const display = ['WAITING', 'CALLED', 'COMPLETED'].includes(incoming.status);
    const next = { ...trip, status: incoming.status, seen: [...trip.seen, incoming.eventId].slice(-30), lastEventAt: incoming.occurredAt || trip.lastEventAt };
    commit(terminal ? null : next);
    if (terminal) {
      removeDeliverySession(trip.code);
      void detachPush(trip.code).catch(() => {});
    }
    silence();
    setNotice(display ? incoming : null);
    if (display && document.visibilityState === 'visible' && document.hasFocus()) {
      if (isDeviceAudioReady()) {
        const ctx = ensureAudio();
        stopSound.current = (incoming.status === 'CALLED' ? playRepeatingChimeWithCtx(ctx) : playChimeWithCtx(ctx, 0.5))?.stop ?? null;
      }
      buzz(incoming.status === 'CALLED' ? [300, 150, 300, 150, 600] : [150]);
    }
  }, [commit, detachPush, silence]);

  // Keep the subscription alive through route changes; joining a detail page
  // is only another room lease, never the owner of personal notifications.
  useEffect(() => {
    const code = followed?.code;
    if (!code) return;
    let disposed = false;
    const release = retainTrackRoom(socket, code);
    const handleSnapshot = (delivery: TrackDelivery) => {
      if (delivery.registrationCode !== code) return;
      receive(noticeFromDelivery(delivery));
    };
    const sync = () => {
      void fetchDeliveryByCode(code).then((delivery) => { if (!disposed) handleSnapshot(delivery); }).catch((e: { response?: { status?: number } }) => {
        if (!disposed && [403, 404].includes(e.response?.status ?? 0) && current.current?.code === code) stopFollowing();
      });
    };
    const reconnect = () => { sync(); void connectPush(code); };
    socket.on('driver_notification', receive);
    const updated = (event: { registrationCode: string }) => { if (event.registrationCode === code) sync(); };
    socket.on('track_updated', updated);
    socket.on('connect', reconnect);
    const onVisible = () => {
      if (document.visibilityState === 'visible') { sync(); void connectPush(code); }
    };
    const onPush = (event: MessageEvent) => {
      if (event.data?.type === 'driver-push-received' && event.data.payload?.deliveryCode === code) sync();
    };
    window.addEventListener('focus', sync);
    window.addEventListener('online', reconnect);
    document.addEventListener('visibilitychange', onVisible);
    navigator.serviceWorker?.addEventListener('message', onPush);
    sync();
    void connectPush(code);
    return () => {
      disposed = true;
      release();
      socket.off('driver_notification', receive);
      socket.off('track_updated', updated);
      socket.off('connect', reconnect);
      window.removeEventListener('focus', sync);
      window.removeEventListener('online', reconnect);
      document.removeEventListener('visibilitychange', onVisible);
      navigator.serviceWorker?.removeEventListener('message', onPush);
    };
  }, [followed?.code, socket, receive, connectPush, silence, stopFollowing]);

  useEffect(() => {
    const update = (event?: Event) => {
      const next = event?.type === FOLLOW_CHANGED ? (event as CustomEvent<FollowedTrip | null>).detail : readFollowedTrip();
      if (current.current?.code !== next?.code) { silence(); setNotice(null); }
      current.current = next;
      setFollowed(next);
    };
    const storage = (event: StorageEvent) => { if (event.key === FOLLOW_KEY || event.key === null) update(); };
    window.addEventListener('storage', storage);
    window.addEventListener(FOLLOW_CHANGED, update);
    return () => { window.removeEventListener('storage', storage); window.removeEventListener(FOLLOW_CHANGED, update); silence(); };
  }, [silence]);

  useEffect(() => {
    const context = (event: MessageEvent) => {
      if (event.data?.type === 'driver-notification-context') {
        event.ports[0]?.postMessage({ code: current.current?.code ?? null });
      }
    };
    navigator.serviceWorker?.addEventListener('message', context);
    return () => navigator.serviceWorker?.removeEventListener('message', context);
  }, []);

  useEffect(() => {
    if (!notice || notice.status === 'CALLED') return;
    const timer = window.setTimeout(() => { silence(); setNotice(null); }, 10_000);
    return () => window.clearTimeout(timer);
  }, [notice, silence]);

  return <Context.Provider value={{ follow, enableNotifications }}>
    {children}
    <Modal open={!!notice} centered zIndex={3000} width={720} closable={false} mask={{ closable: false }} keyboard={false}
      afterOpenChange={(open) => { if (open) dismissNoticeButton.current?.focus(); }}
      footer={<Button ref={dismissNoticeButton} type="primary" size="large" block onClick={() => { silence(); setNotice(null); }}>Đã hiểu — Đóng thông báo</Button>}>
      {notice && <Result status={notice.status === 'CALLED' ? 'warning' : 'success'} icon={notice.status === 'CALLED' ? <NotificationOutlined /> : <CheckCircleOutlined />} title={notice.title} subTitle={<Space orientation="vertical"><Typography.Text strong className="!text-xl">{notice.body}</Typography.Text><Typography.Text type="secondary" className="break-all">Mã chuyến: {notice.deliveryCode}</Typography.Text></Space>} />}
    </Modal>
  </Context.Provider>
}

export function useDriverNotifications() {
  const context = useContext(Context);
  if (!context) throw new Error('DriverNotificationsProvider is missing');
  return context;
}
