import { ReceivingUnit, type ReceivingUnit as ReceivingUnitCode } from '../../domain/unitCodes';
import { GoodsType, VehicleType } from '@prisma/client';
import { z } from 'zod';

const registerSchema = z.object({
  vendorName: z.string().optional().default(''),
  driverName: z.string().default(''),
  driverPhone: z.string().trim().min(1, 'Vui lòng nhập số điện thoại'),
  vehiclePlate: z.string().min(1, 'Biển số xe bắt buộc'),
  vehicleType: z.enum([VehicleType.TRUCK, VehicleType.MOTORBIKE]),
  receivingUnit: z.string().trim().min(1).transform((value) => value.toUpperCase()),
  // Khu vực tài xế đã chọn trên header. Bắt buộc: không còn fallback về khu vực mặc định.
  businessLocationId: z.string().trim().min(1, 'Vui lòng chọn khu vực giao hàng'),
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
  code: z.string().min(1, 'Vui lòng nhập mã PO hoặc mã Thi Công'),
  // Khu vực tài xế đã chọn; mã phải thuộc đúng khu vực này.
  businessLocationId: z.string().trim().min(1, 'Vui lòng chọn khu vực giao hàng'),
});

const checkInLookupSchema = z.object({
  registrationCode: z.string().optional(),
  vehiclePlate: z.string().optional(),
  /** ADMIN_OPE trở lên xác nhận check-in ngoài khung giờ giao hàng. */
  overrideDeliveryWindow: z.boolean().optional(),
});

const checkInByIdSchema = z.object({
  overrideDeliveryWindow: z.boolean().optional(),
}).optional().default({});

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
  parseCheckInById: (body: unknown): { overrideDeliveryWindow?: boolean } => checkInByIdSchema.parse(body ?? {}),
  parseCall: (body: unknown) => callSchema.parse(body),
  parseCancelReason: (body: unknown): string => cancelSchema.parse(body).reason,
};
