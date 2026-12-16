import type { DeliveryRegistration } from '../../lib/types';
import { deliveryUnitPresentation, formatTicketCode as formatDynamicTicketCode } from '../../lib/unitPresentation';
import { GOODS_LABEL, VEHICLE_LABEL } from './constants';

export function parseCheckInInput(input: string): { mode: 'plate' | 'code'; value: string } | { error: string } {
  const value = input.trim().toUpperCase();
  if (!value) return { error: 'Vui lòng nhập biển số xe hoặc mã đăng ký.' };
  if (/^[A-Z]/.test(value)) {
    if (value.length <= 9) return { error: 'Mã đăng ký phải dài hơn 9 ký tự.' };
    return { mode: 'code', value };
  }
  if (!/^\d/.test(value)) return { error: 'Vui lòng nhập biển số xe hoặc mã đăng ký bắt đầu bằng chữ hoặc số.' };

  const plate = value.replace(/[\s.-]/g, '');
  if (plate.length > 9) return { mode: 'code', value };
  if (plate.length < 7) return { error: 'Biển số xe cần ít nhất 7 ký tự.' };
  return { mode: 'plate', value: plate };
}

export function getTicketCode(delivery: DeliveryRegistration): string {
  return formatDynamicTicketCode(
    delivery.receivingUnit,
    delivery.vehicleType,
    delivery.ticketNumber ?? 0,
    delivery.unitConfig,
  );
}

export function getUnitMeta(delivery: DeliveryRegistration) {
  return deliveryUnitPresentation(delivery);
}

export function getWaitingMinutes(delivery: DeliveryRegistration, now = Date.now()): number | null {
  if (!delivery.checkinTime) return null;
  return Math.round((now - new Date(delivery.checkinTime).getTime()) / 60000);
}

export function buildWaitingCsvRows(deliveries: DeliveryRegistration[]) {
  const now = Date.now();
  return deliveries.map((delivery) => [
    delivery.ticketNumber != null ? getTicketCode(delivery) : '',
    delivery.registrationCode,
    delivery.vehiclePlate,
    delivery.driverName,
    delivery.vendorName,
    getUnitMeta(delivery).label,
    GOODS_LABEL[delivery.goodsType] ?? delivery.goodsType,
    VEHICLE_LABEL[delivery.vehicleType] ?? delivery.vehicleType,
    delivery.status === 'WAITING' ? getWaitingMinutes(delivery, now) ?? '' : '',
  ]);
}
