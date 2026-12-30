import type { ColumnConfig } from './types';

export const DELIVERY_COLUMNS: ColumnConfig[] = [
  { key: 'registrationCode',   label: 'Mã chuyến',      sortable: true,  defaultVisible: true },
  { key: 'vendorName',         label: 'Nhà cung cấp',   sortable: false, defaultVisible: true },
  { key: 'driverName',         label: 'Tài xế',          sortable: false, defaultVisible: true },
  { key: 'vehiclePlate',       label: 'Biển số',         sortable: false, defaultVisible: true },
  { key: 'receivingUnit',      label: 'Đơn vị nhận',     sortable: true,  defaultVisible: true },
  { key: 'goodsType',          label: 'Loại hàng',       sortable: true,  defaultVisible: true },
  { key: 'vehicleType',        label: 'Loại xe',         sortable: true,  defaultVisible: true },
  { key: 'finalStatus',        label: 'Trạng thái',      sortable: true,  defaultVisible: true },
  { key: 'ticketNumber',       label: 'Số phiếu',        sortable: true,  defaultVisible: true },
  { key: 'assignedSlotCode',   label: 'Slot',            sortable: false, defaultVisible: true },
  { key: 'callCount',          label: 'Số lần gọi',      sortable: true,  defaultVisible: true },
  { key: 'registeredAt',       label: 'Giờ đăng ký',     sortable: true,  defaultVisible: true },
  { key: 'checkinTime',        label: 'Giờ check-in',    sortable: true,  defaultVisible: true },
  { key: 'calledTime',         label: 'Giờ gọi',         sortable: true,  defaultVisible: true },
  { key: 'receivingStartTime', label: 'Giờ bắt đầu nhận', sortable: true, defaultVisible: true },
  { key: 'completedTime',      label: 'Giờ hoàn tất',    sortable: true,  defaultVisible: true },
  { key: 'closeReason',        label: 'Lý do đóng',      sortable: false, defaultVisible: true },
  { key: 'archivedAt',         label: 'Thời gian lưu trữ', sortable: true, defaultVisible: true },
];

export const REGISTRATION_COLUMNS: ColumnConfig[] = [
  { key: 'registeredAt',         label: 'Giờ đăng ký',          sortable: true,  defaultVisible: true },
  { key: 'registrationCode',     label: 'Mã đăng ký',           sortable: true,  defaultVisible: true },
  { key: 'vehiclePlate',         label: 'Biển số',              sortable: true,  defaultVisible: true },
  { key: 'dailyRegistrationCount', label: 'Số lần đăng ký trong ngày', sortable: false, defaultVisible: true },
  { key: 'status',               label: 'Trạng thái',           sortable: false, defaultVisible: true },
  { key: 'deviceType',           label: 'Thiết bị',             sortable: false, defaultVisible: true },
  { key: 'registrationSource',   label: 'Hình thức',            sortable: false, defaultVisible: true },
  { key: 'poNumber',             label: 'Mã PO / Thi Công',     sortable: false, defaultVisible: true },
  { key: 'driverName',           label: 'Tài xế',               sortable: false, defaultVisible: true },
  { key: 'driverPhone',          label: 'Số điện thoại',        sortable: false, defaultVisible: true },
  { key: 'vendorName',           label: 'Nhà cung cấp',         sortable: false, defaultVisible: true },
  { key: 'receivingUnit',        label: 'Đơn vị nhận',          sortable: true,  defaultVisible: true },
  { key: 'vehicleType',          label: 'Loại xe',              sortable: true,  defaultVisible: true },
  { key: 'goodsType',            label: 'Loại hàng',            sortable: false, defaultVisible: true },
  { key: 'note',                 label: 'Ghi chú',              sortable: false, defaultVisible: true },
];

export const AUDIT_COLUMNS: ColumnConfig[] = [
  { key: 'createdAt',   label: 'Thời gian',    sortable: true,  defaultVisible: true },
  { key: 'actorLabel',  label: 'Người thực hiện', sortable: false, defaultVisible: true },
  { key: 'actorType',   label: 'Loại người thực hiện', sortable: true, defaultVisible: true },
  { key: 'action',      label: 'Hành động',     sortable: true,  defaultVisible: true },
  { key: 'targetType',  label: 'Đối tượng',     sortable: true,  defaultVisible: true },
  { key: 'targetId',    label: 'Mã đối tượng',  sortable: false, defaultVisible: true },
  { key: 'before',      label: 'Trước',          sortable: false, defaultVisible: true },
  { key: 'after',       label: 'Sau',            sortable: false, defaultVisible: true },
];

// Nhãn tiếng Việt cho mã hành động audit do backend ghi (services/auditLog.ts).
export const AUDIT_ACTION_LABEL: Record<string, string> = {
  'delivery.check_in': 'Check-in xe giao hàng',
  'delivery.auto_assign': 'Tự động gọi xe vào vị trí',
  'delivery.manual_call': 'Gọi xe vào vị trí',
  'delivery.start_receiving': 'Bắt đầu nhận hàng',
  'delivery.complete': 'Hoàn tất nhận hàng',
  'delivery.cancel': 'Hủy lượt giao hàng',
  'delivery.auto_cancel_called_no_show': 'Tự động hủy do xe không vào vị trí khi được gọi',
  'delivery.registration_superseded': 'Thay thế lượt đăng ký cũ bằng lượt đăng ký mới',
  'slot.create': 'Tạo vị trí nhận hàng',
  'slot.update': 'Cập nhật vị trí nhận hàng',
  'slot.deactivate': 'Ngừng hoạt động vị trí nhận hàng',
  'slot.delete': 'Xóa vị trí nhận hàng',
  'zone.create': 'Tạo khu vận hành',
  'zone.update': 'Cập nhật khu vận hành',
  'zone.delete': 'Xóa khu vận hành',
  'unit_config.create': 'Tạo đơn vị nhận hàng',
  'unit_config.update': 'Cập nhật đơn vị nhận hàng',
  'unit_config.deactivate': 'Ngừng hoạt động đơn vị nhận hàng',
  'unit_config.delete': 'Xóa đơn vị nhận hàng',
  'time_window.create': 'Tạo khung giờ check-in',
  'time_window.update': 'Cập nhật khung giờ check-in',
  'time_window.delete': 'Xóa khung giờ check-in',
  'goods_type.create': 'Tạo loại hàng',
  'goods_type.update': 'Cập nhật loại hàng',
  'goods_type.delete': 'Xóa loại hàng',
  'priority_vendor.create': 'Thêm NCC Ưu tiên',
  'priority_vendor.update': 'Cập nhật NCC Ưu tiên',
  'priority_vendor.deactivate': 'Ngừng hoạt động NCC Ưu tiên',
  'receiving_time_config.create': 'Tạo cấu hình thời gian nhận hàng',
  'receiving_time_config.update': 'Cập nhật cấu hình thời gian nhận hàng',
  'receiving_time_config.delete': 'Xóa cấu hình thời gian nhận hàng',
  'device.create': 'Tạo thiết bị',
  'device.update': 'Cập nhật thiết bị',
  'device.deactivate': 'Ngừng hoạt động thiết bị',
  'user.create': 'Tạo tài khoản',
  'user.update': 'Cập nhật tài khoản',
  'user.delete': 'Xóa tài khoản',
  'user.reset_password': 'Đặt lại mật khẩu tài khoản',
  'user.regenerate': 'Cấp lại thông tin đăng nhập tài khoản',
  'business_location.create': 'Tạo khu vực kinh doanh',
  'business_location.update': 'Cập nhật khu vực kinh doanh',
  'business_location.deactivate': 'Ngừng hoạt động khu vực kinh doanh',
  'business_location.delete': 'Xóa khu vực kinh doanh',
  'app_config.create': 'Tạo cấu hình ứng dụng',
  'app_config.update': 'Cập nhật cấu hình ứng dụng',
  'app_config.delete': 'Xóa cấu hình ứng dụng',
  'seeding.registered_deliveries': 'Tạo dữ liệu đăng ký giao hàng mô phỏng',
};

// Tên đối tượng theo tiền tố mã hành động, dùng dựng nhãn khi gặp hành động mới chưa có trong AUDIT_ACTION_LABEL.
export const AUDIT_ACTION_ENTITY_LABEL: Record<string, string> = {
  delivery: 'lượt giao hàng',
  slot: 'vị trí nhận hàng',
  zone: 'khu vận hành',
  unit_config: 'đơn vị nhận hàng',
  time_window: 'khung giờ check-in',
  goods_type: 'loại hàng',
  priority_vendor: 'NCC Ưu tiên',
  receiving_time_config: 'cấu hình thời gian nhận hàng',
  device: 'thiết bị',
  user: 'tài khoản',
  business_location: 'khu vực kinh doanh',
  app_config: 'cấu hình ứng dụng',
};

export const AUDIT_ACTION_VERB_LABEL: Record<string, string> = {
  create: 'Tạo',
  update: 'Cập nhật',
  delete: 'Xóa',
  deactivate: 'Ngừng hoạt động',
};

export const AUDIT_TARGET_LABEL: Record<string, string> = {
  DeliveryRegistration: 'Lượt giao hàng',
  Slot: 'Vị trí nhận hàng',
  Zone: 'Khu vận hành',
  UnitConfig: 'Đơn vị nhận hàng',
  DeliveryTimeWindow: 'Khung giờ check-in',
  UnitGoodsType: 'Loại hàng',
  PriorityVendor: 'NCC Ưu tiên',
  ReceivingTimeConfig: 'Cấu hình thời gian nhận hàng',
  Device: 'Thiết bị',
  User: 'Tài khoản',
  BusinessLocation: 'Khu vực kinh doanh',
  AppConfig: 'Cấu hình ứng dụng',
};

export const STATUS_LABEL: Record<string, string> = {
  COMPLETED: 'Hoàn tất',
  CANCELLED: 'Đã hủy',
  EXPIRED: 'Hết hạn',
  INCOMPLETED: 'Chưa hoàn tất',
};


export const GOODS_LABEL: Record<string, string> = {
  FRESH_FOOD: 'Hàng bảo quản nhiệt độ',
  PRIORITY_VENDOR: 'NCC Ưu tiên',
  GENERAL_GOODS: 'Hàng thông thường',
  THI_CONG: 'Thi công',
};

export const VEHICLE_LABEL: Record<string, string> = {
  TRUCK: 'Xe tải',
  MOTORBIKE: 'Xe máy',
};

export const REGISTRATION_DEVICE_LABEL: Record<string, string> = {
  MOBILE: 'Đăng ký trên điện thoại',
  DESKTOP: 'Đăng ký trên máy tính',
};

export const REGISTRATION_SOURCE_LABEL: Record<string, string> = {
  QUICK: 'Đăng ký nhanh',
  MANUAL: 'Đăng ký thủ công',
};

export const ACTOR_TYPE_LABEL: Record<string, string> = {
  USER: 'Người dùng',
  STAFF: 'Nhân viên',
  DEVICE: 'Thiết bị',
  SYSTEM: 'Hệ thống',
};

export const EVENT_LABEL: Record<string, { label: string; icon: string; accent?: string }> = {
  REGISTERED: { label: 'Đăng ký giao hàng', icon: '' },
  CHECKED_IN: { label: 'Check-in tại cổng', icon: '' },
  AUTO_ASSIGNED: { label: 'Tự động gọi vào vị trí', icon: '' },
  MANUAL_CALLED: { label: 'Gọi vào vị trí', icon: '' },
  RECALLED: { label: 'Gọi lại', icon: '' },
  REASSIGNED_SLOT: { label: 'Đổi vị trí nhận hàng', icon: '' },
  RECEIVING_STARTED: { label: 'Bắt đầu nhận hàng', icon: '' },

  COMPLETED: { label: 'Hoàn tất nhận hàng', icon: '' },
  CANCELLED: { label: 'Đã hủy', icon: '' },
  EXPIRED_NO_SHOW: { label: 'Hết hạn: không tới check-in', icon: '' },
  EXPIRED_WAITING: { label: 'Hết hạn: không nhận hàng', icon: '' },
  INCOMPLETED: { label: 'Chưa hoàn tất cuối ngày', icon: '' },
  ARCHIVED: { label: 'Đã lưu lịch sử', icon: '' },
};

export const DEFAULT_PAGE_SIZE = 50;

export const DELIVERY_STORAGE_KEY = 'histories-delivery-columns';
export const AUDIT_STORAGE_KEY = 'histories-audit-columns';
export const REGISTRATION_STORAGE_KEY = 'histories-registration-columns';
