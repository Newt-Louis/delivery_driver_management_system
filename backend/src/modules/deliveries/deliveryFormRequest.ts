import { ReceivingUnit, type ReceivingUnit as ReceivingUnitCode } from '../../domain/unitCodes';
import { GoodsType, VehicleType } from '@prisma/client';
import { z } from 'zod';
import { normalizeVehiclePlate } from '../../domain/vehiclePlate';

const registerSchema = z.object({
  vendorName: z.string().optional().default(''),
  driverName: z.string().default(''),
  driverPhone: z.string().trim().min(1, 'Vui lòng nhập số điện thoại'),
  vehiclePlate: z.string().min(1, 'Biển số xe bắt buộc'),
  vehicleType: z.enum([VehicleType.TRUCK, VehicleType.MOTORBIKE]),
  receivingUnit: z.string().trim().min(1).transform((value) => value.toUpperCase()),
  // Khu vực tài xế đã chọn trên header. Bắt buộc: không còn fallback về khu vực mặc định.
  businessLocationId: z.string().trim().max(128).min(1, 'Vui lòng chọn khu vực giao hàng'),
  unitConfigId: z.string().min(1).optional(),
  goodsType: z.nativeEnum(GoodsType),
  unitGoodsTypeId: z.string().optional(),
  poNumber: z.string().optional().default(''),
  vendorCode: z.string().optional(),
  requestedTime: z.string().optional(),
  deliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  note: z.string().optional(),
  quickVerificationToken: z.string().optional(),
  manualRegistration: z.boolean().optional(),
  clientDevice: z.object({ mobile: z.boolean().optional() }).optional(),
});

const quickVerifySchema = z.object({
  code: z.string().max(64).min(1, 'Vui lòng nhập mã PO hoặc mã Thi Công'),
  // Khu vực tài xế đã chọn; mã phải thuộc đúng khu vực này.
  businessLocationId: z.string().trim().max(128).min(1, 'Vui lòng chọn khu vực giao hàng'),
});

const checkInLookupSchema = z.object({
  registrationCode: z.string().trim().toUpperCase()
    .min(10, 'Mã đăng ký phải có ít nhất 10 ký tự.')
    .max(64, 'Mã đăng ký quá dài.')
    .regex(/^[A-Z0-9]+$/, 'Mã đăng ký chỉ gồm chữ hoa và số.')
    .optional(),
  vehiclePlate: z.string()
    .trim()
    .max(20, 'Biển số xe quá dài.')
    .transform(normalizeVehiclePlate)
    .pipe(z.string()
      .min(7, 'Biển số xe cần ít nhất 7 ký tự.')
      .max(12, 'Biển số xe quá dài.')
      .regex(/^[A-Z0-9]+$/, 'Biển số xe chỉ gồm chữ hoa và số.'))
    .optional(),
  /** ADMIN_OPE trở lên xác nhận check-in ngoài khung giờ giao hàng. */
  overrideDeliveryWindow: z.boolean().optional(),
});

const callSchema = z.object({ slotId: z.string(), waitingOnly: z.boolean().optional() });

const cancelSchema = z.object({
  reason: z.string().trim().min(3, 'Vui lòng nhập lý do hủy'),
});

export type RegisterDeliveryPayload = z.infer<typeof registerSchema>;
export type QuickVerifyPayload = z.infer<typeof quickVerifySchema>;
export type CheckInLookupPayload = z.infer<typeof checkInLookupSchema>;

export const DeliveryFormRequest = {
  parseAutoDispatchUnit: (unit: string): ReceivingUnitCode | null => (
    unit?.trim() ? unit.trim().toUpperCase() as ReceivingUnit : null
  ),
  parseRegister: (body: unknown): RegisterDeliveryPayload => registerSchema.parse(body),
  parseQuickVerify: (body: unknown): QuickVerifyPayload => quickVerifySchema.parse(body),
  parseListQuery: (query: Record<string, unknown>) => ({
    unit: typeof query.unit === 'string' ? query.unit.trim().toUpperCase() as ReceivingUnit : undefined,
    goodsType: typeof query.goodsType === 'string' ? query.goodsType as GoodsType : undefined,
    status: typeof query.status === 'string' ? query.status : undefined,
  }),
  parseCheckInLookup: (body: unknown): CheckInLookupPayload => checkInLookupSchema.parse(body),
  parseCall: (body: unknown) => callSchema.parse(body),
  parseCancelReason: (body: unknown): string => cancelSchema.parse(body).reason,
};
