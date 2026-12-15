import type { GoodsType, VehicleType } from './types';

export const VEHICLE_INFO: Record<VehicleType, {
  label: string;
  activeBorder: string;
  activeBg: string;
  hint: string;
}> = {
  TRUCK:     { label: 'Xe Tải',  activeBorder: 'border-thisodominant-400', activeBg: 'bg-thisodominant-50', hint: 'Xe tải, xe container' },
  MOTORBIKE: { label: 'Xe Máy', activeBorder: 'border-thisodominant-400', activeBg: 'bg-thisodominant-50', hint: 'Xe máy, xe gắn máy' },
};

export const GOODS_LABEL: Record<GoodsType | string, string> = {
  FRESH_FOOD:     'Hàng bảo quản nhiệt độ',
  GENERAL_GOODS:  'Hàng thường',
  PRIORITY_VENDOR: 'NCC Ưu tiên',
  THI_CONG:       'Thi công',
};

export const STEP_TITLES = ['Điểm giao & Loại hàng', 'Đơn hàng', 'Thông tin tài xế', 'Xác nhận'];

export const STEP_HINTS = [
  'Chọn nơi bạn sẽ giao hàng đến',
  'Kiểm tra ngày giao và nhập thông tin đơn hàng',
  'Thông tin xe và người liên hệ',
  'Kiểm tra lại trước khi xác nhận',
];

export const LS_KEY = 'qms_driver_info';
/** Tên antd Form của wizard thủ công; dùng làm tiền tố id field để cuộn tới lỗi. */
export const REGISTER_FORM_NAME = 'register-manual';
export const AUTO_TRACK_SECONDS = 15;
