import api from '../../lib/api';
import { detectClientMobile } from '../../lib/clientDevice';
import type { BusinessLocation, ReceivingUnit, UnitConfig, /* UnitGoodsType, */ VehicleType, GoodsType } from '../../lib/types';

export type RegisterDeliveryPayload = {
  businessLocationId: string;
  unitConfigId: string;
  vendorName: string;
  driverName: string;
  driverPhone: string;
  vehiclePlate: string;
  vehicleType: VehicleType | '';
  receivingUnit: ReceivingUnit | '';
  goodsType: GoodsType | '';
  unitGoodsTypeId?: string;
  poNumber?: string;
  vendorCode?: string;
  requestedTime?: string;
  deliveryDate?: string;
  note?: string;
  quickVerificationToken?: string;
  manualRegistration?: boolean;
};

export type RegisterDeliveryResponse = {
  vendorName: string;
  registrationCode: string;
  goodsType: GoodsType;
};

export type VehicleAvailabilityOption = {
  vehicleType: VehicleType;
  slotCount: number;
  capacity: number;
};

export type QuickRegistrationKind = 'PO' | 'CONSTRUCTION';

export type QuickVerifyResponse = {
  kind: QuickRegistrationKind;
  orderCode: string;
  businessLocationId: string;
  businessLocationCode: string;
  businessLocationName: string;
  unitConfigId: string;
  receivingUnit: string;
  unitDisplayName: string;
  unitIcon: string | null;
  unitLogoUrl: string | null;
  goodsType: GoodsType;
  deliveryDate: string;
  vendorCode?: string;
  vendorName?: string;
  title?: string;
  externalMessage?: string;
  verificationToken: string;
};

export type PublicUnitScope = {
  businessLocationId?: string;
  unitConfigId?: string;
};

export type PriorityVendorSuggestion = {
  vendorCode: string;
  vendorName: string;
};

export async function getPublicBusinessLocations(): Promise<BusinessLocation[]> {
  const res = await api.get('/api/units/public/business-locations');
  return res.data;
}

export async function getPublicUnitConfigs(businessLocationId: string): Promise<UnitConfig[]> {
  const res = await api.get('/api/units/public/configs', { params: { businessLocationId } });
  return res.data;
}

export async function getUnitConfig(unit: ReceivingUnit, scope?: PublicUnitScope): Promise<UnitConfig> {
  const res = await api.get(`/api/units/${unit}/config`, { params: scope });
  return res.data;
}

// ⛔ Tính năng thêm loại hàng (unit_goods_types) đang tạm khóa — hệ thống chỉ dùng 3 loại mặc định từ enum GoodsType.
// export async function getUnitGoodsTypes(unit: ReceivingUnit, scope?: PublicUnitScope): Promise<UnitGoodsType[]> {
//   const res = await api.get(`/api/units/${unit}/goods-types`, { params: scope });
//   return res.data;
// }

export async function getVehicleAvailability(
  unit: ReceivingUnit,
  params: { goodsType: GoodsType; unitGoodsTypeId?: string },
  scope?: PublicUnitScope,
): Promise<{ vehicles: VehicleAvailabilityOption[]; reason?: string }> {
  const res = await api.get(`/api/units/${unit}/vehicle-availability`, { params: { ...params, ...scope } });
  return res.data;
}

export async function checkPriorityVendor(code: string, unit: ReceivingUnit, scope: Required<PublicUnitScope>) {
  const res = await api.get('/api/priority-vendors/check', {
    params: { code, unit, ...scope },
  });
  return res.data as {
    isPriorityVendor: boolean;
    vendor?: { vendorName?: string | null } | null;
  };
}

export async function getPriorityVendorSuggestions(query: string, scope: Required<PublicUnitScope>): Promise<PriorityVendorSuggestion[]> {
  const res = await api.get('/api/priority-vendors/suggestions', {
    params: { q: query, ...scope },
  });
  return res.data.vendors as PriorityVendorSuggestion[];
}

export async function registerDelivery(payload: RegisterDeliveryPayload, attempt: { current: { payload: string; key: string } | null }): Promise<RegisterDeliveryResponse> {
  const serialized = JSON.stringify(payload);
  if (attempt.current?.payload !== serialized) {
    // getRandomValues also works on the HTTP development server.
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    const key = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
    attempt.current = { payload: serialized, key };
  }
  const mobile = detectClientMobile();
  const res = await api.post('/api/deliveries/register', {
    ...payload,
    ...(mobile === undefined ? {} : { clientDevice: { mobile } }),
  }, { headers: { 'Idempotency-Key': attempt.current.key } });
  return res.data;
}

export async function createManualRegistrationCode(): Promise<{ code: string; deliveryDate: string }> {
  const res = await api.post('/api/deliveries/manual-registration-code');
  return res.data;
}

export async function quickVerifyOrderCode(code: string, businessLocationId: string): Promise<QuickVerifyResponse> {
  const res = await api.post('/api/deliveries/quick-verify', { code, businessLocationId });
  return res.data;
}
