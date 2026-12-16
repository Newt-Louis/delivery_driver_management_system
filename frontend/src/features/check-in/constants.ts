import type { GoodsType, VehicleType } from '../../lib/types';
export const VEHICLE_LABEL: Record<VehicleType, string> = {
  TRUCK: 'Xe Tải',
  MOTORBIKE: 'Xe Máy',
};

export const GOODS_LABEL: Record<GoodsType, string> = {
  FRESH_FOOD: 'Tươi sống',
  GENERAL_GOODS: 'Hàng thường',
  PRIORITY_VENDOR: 'NCC Ưu tiên',
  THI_CONG: 'Thi công',
};

export const WAITING_CSV_HEADERS = [
  'Số thẻ',
  'Mã ĐK',
  'Biển số',
  'Tài xế',
  'Nhà CC',
  'Đơn vị',
  'Loại hàng',
  'Loại xe',
  'Chờ (phút)',
];
