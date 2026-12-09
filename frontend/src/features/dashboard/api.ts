import api from '../../lib/api';
import type { DashboardSummary, DeliveryRegistration, DispatchData } from '../../lib/types';
import type { BorrowableSlotsResponse, DeliveryLifecycleAction } from './types';

export async function fetchDashboardSummary(): Promise<DashboardSummary> {
  const response = await api.get('/api/dashboard/summary');
  return response.data;
}

export async function fetchDashboardDispatch(): Promise<DispatchData> {
  const response = await api.get('/api/dashboard/dispatch');
  return response.data;
}

export async function fetchDeliveryDetail(id: string): Promise<DeliveryRegistration> {
  const response = await api.get(`/api/deliveries/${id}`);
  return response.data;
}

export async function fetchBorrowableSlots(deliveryId: string): Promise<BorrowableSlotsResponse> {
  const response = await api.get(`/api/deliveries/${deliveryId}/borrowable-slots`);
  return response.data;
}

export async function callDelivery(deliveryId: string, slotId: string, waitingOnly = false): Promise<void> {
  await api.patch(`/api/deliveries/${deliveryId}/call`, { slotId, waitingOnly });
}

export async function runDeliveryAction(id: string, action: DeliveryLifecycleAction, reason?: string): Promise<void> {
  await api.patch(`/api/deliveries/${id}/${action}`, action === 'cancel' ? { reason } : undefined);
}

export async function expireStaleDeliveries(): Promise<string> {
  const response = await api.post('/api/dashboard/expire-stale');
  return response.data.message;
}
