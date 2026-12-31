import { trackToken, rememberTrackToken, forgetTrackToken } from './access';
import api from '../../lib/api';
import type { TrackDelivery } from './types';

export type TrackSummary = Pick<TrackDelivery, 'registrationCode' | 'vehiclePlate'>;

export async function fetchTrackSummary(code: string): Promise<TrackSummary> {
  return (await api.get<TrackSummary>(`/api/track/${encodeURIComponent(code)}`)).data;
}

export async function verifyTrackPhone(code: string, phone: string) {
  const { data } = await api.post<{ token: string }>(`/api/track/${encodeURIComponent(code)}/verify-phone`, { phone });
  rememberTrackToken(code, data.token);
}

export async function fetchDeliveryByCode(code: string): Promise<TrackDelivery> {
  const token = trackToken(code);
  try {
    return (await api.get<TrackDelivery>(`/api/track/${encodeURIComponent(code)}/details`, { headers: { 'X-Track-Access': token } })).data;
  } catch (error) {
    if ((error as { response?: { status: number } }).response?.status === 403 && token === trackToken(code)) {
      forgetTrackToken(code);
      window.dispatchEvent(new CustomEvent('track-access-expired', { detail: code }));
    }
    throw error;
  }
}

export async function searchByPlate(plate: string): Promise<{ registrationCode: string }> {
  return (await api.get<{ registrationCode: string }>('/api/track/search', { params: { plate } })).data;
}

export async function fetchVapidKey(): Promise<{ publicKey: string }> {
  return (await api.get<{ publicKey: string }>('/api/push/vapid-public-key')).data;
}

export async function postPushSubscription(subscription: object, deliveryCode: string): Promise<void> {
  await api.post('/api/push/subscribe', { subscription, deliveryCode }, { headers: { 'X-Track-Access': trackToken(deliveryCode) } });
}
