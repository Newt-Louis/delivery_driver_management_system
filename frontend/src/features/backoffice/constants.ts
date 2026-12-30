import type { GoodsType } from '../../lib/types';
import type { BackofficeTab, DeviceType } from './types';

export const DEVICE_TYPE_LABEL: Record<DeviceType, string> = {
  FIXED_DEVICE: 'Thiết bị cố định',
  PDA: 'Máy PDA',
  TABLET: 'Máy tính bảng',
  TV: 'Màn hình TV',
};

export const VEHICLE_LABEL: Record<string, string> = {
  TRUCK: 'Xe Tải',
  MOTORBIKE: 'Xe Máy',
};

export const STATUS_LABEL: Record<string, string> = {
  AVAILABLE: 'Trống',
  OCCUPIED: 'Đang dùng',
  RESERVED: 'Đặt trước',
  MAINTENANCE: 'Bảo trì',
};

export const STATUS_COLOR: Record<string, string> = {
  AVAILABLE: 'bg-green-100 text-green-800',
  OCCUPIED: 'bg-red-100 text-red-800',
  RESERVED: 'bg-yellow-100 text-yellow-800',
  MAINTENANCE: 'bg-gray-200 text-gray-600',
};

export const GOODS_LABELS: Record<GoodsType, string> = {
  FRESH_FOOD: 'Tươi sống',
  PRIORITY_VENDOR: 'NCC Ưu tiên',
  GENERAL_GOODS: 'Hàng thường',
  THI_CONG: 'Thi công',
};

export const BACKOFFICE_TABS: readonly [BackofficeTab, string, string][] = [
  ['zones', 'Quản lý Khu', 'Quản lý các khu nhận hàng vật lý. Mỗi khu có thể chứa nhiều slot và phục vụ nhiều đơn vị.'],
  ['slots', 'Quản lý Slot', 'Quản lý slot và cấu hình đơn vị nhận hàng theo quyền tài khoản.'],
  ['units', 'Cấu hình Đơn vị', 'Cấu hình khung giờ nhận hàng, slot booking và tự động hủy cho từng đơn vị.'],
  ['brand', 'Thương hiệu', 'Cấu hình logo và tên hiển thị cho từng đơn vị vận hành. Logo xuất hiện trên màn hình chờ và phiếu in.'],
  ['priorityvendors', 'NCC Ưu tiên', 'Danh sách NCC Ưu tiên của từng đơn vị trong khu vực.'],
  ['staff', 'Nhân viên', 'Quản lý thông tin nhân viên.'],
  ['devices', 'Thiết bị', 'Đăng ký và quản lý thiết bị (TV, PDA, tablet, máy quét) thuộc khu vực kinh doanh hiện tại.'],
];

export function allowedBackofficeTabs(role?: string): BackofficeTab[] {
  if (role === 'SUPERADMIN') return BACKOFFICE_TABS.map(([tab]) => tab);
  if (role === 'ADMIN_LOC') return BACKOFFICE_TABS.map(([tab]) => tab);
  return [];
}

export const ROLE_META: Record<string, { label: string; color: string }> = {
  SUPERADMIN: { label: 'Superadmin', color: 'bg-purple-100 text-purple-700' },
  ADMIN_LOC: { label: 'Admin khu vực', color: 'bg-red-100 text-red-700' },
  ADMIN_OPE: { label: 'Admin vận hành', color: 'bg-orange-100 text-orange-700' },
  RECEIVING: { label: 'Nhận hàng', color: 'bg-sky-100 text-sky-700' },
  CHECKIN: { label: 'Check-in', color: 'bg-amber-100 text-amber-700' },
};

export const STAFF_ROLE_META: Record<string, { label: string; color: string }> = {
  ADMIN_OPE: { label: 'Nhân viên điều phối', color: 'bg-orange-100 text-orange-700' },
  RECEIVING: { label: 'Nhân viên nhận hàng', color: 'bg-sky-100 text-sky-700' },
  CHECKIN: { label: 'Nhân viên check-in', color: 'bg-amber-100 text-amber-700' },
};
