import { DeliveryStatus } from '@prisma/client';

export const DELIVERY_STATUS_LABEL: Record<DeliveryStatus, string> = {
  REGISTERED: 'Đã đăng ký',
  WAITING: 'Đang chờ',
  CALLED: 'Đã gọi',
  RECEIVING: 'Đang nhận',
  COMPLETED: 'Hoàn tất',
  CANCELLED: 'Đã hủy',
  EXPIRED: 'Hết hạn',
  INCOMPLETED: 'Chưa hoàn tất',
};

export function deliveryStatusLabel(status: DeliveryStatus | string): string {
  return DELIVERY_STATUS_LABEL[status as DeliveryStatus] ?? 'Không xác định';
}
