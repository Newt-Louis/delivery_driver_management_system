import { ReceivingUnit, type ReceivingUnit as ReceivingUnitCode } from '../../domain/unitCodes';
import { AuditActorType, DeliveryHistoryFinalStatus, GoodsType, VehicleType } from '@prisma/client';
import { helperFunctions } from '../../helperFunction';

export class HistoryRequestError extends Error {
  statusCode = 400;

  constructor(message: string) {
    super(message);
  }
}

const DELIVERY_SORT_FIELDS = new Set([
  'registrationCode',
  'registeredAt',
  'checkinTime',
  'calledTime',
  'receivingStartTime',
  'completedTime',
  'archivedAt',
  'finalStatus',
  'receivingUnit',
  'goodsType',
  'vehicleType',
  'ticketNumber',
  'callCount',
]);

const REGISTRATION_SORT_FIELDS = new Set([
  'registeredAt',
  'supersededAt',
  'registrationCode',
  'vehiclePlate',
  'receivingUnit',
  'vehicleType',
]);

const REGISTRATION_STATUSES = ['ACTIVE', 'SUPERSEDED'] as const;

const AUDIT_SORT_FIELDS = new Set([
  'createdAt',
  'actorType',
  'action',
  'targetType',
]);

function parseEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  label: string,
): T | undefined {
  const input = helperFunctions.stringValue(value);
  if (!input) return undefined;
  const parsed = helperFunctions.enumValue(input, allowed);
  if (!parsed) throw new HistoryRequestError(`${label} không hợp lệ.`);
  return parsed;
}

function parseOptionalDate(value: unknown, label: string, endOfDay = false): Date | undefined {
  if (!helperFunctions.stringValue(value)) return undefined;
  const parsed = helperFunctions.optionalDateValue(value, endOfDay);
  if (!parsed) throw new HistoryRequestError(`${label} không hợp lệ.`);
  return parsed;
}

function parsePage(value: unknown): number {
  const parsed = helperFunctions.parsePositiveInt(value, 1, 10_000);
  if (parsed === null) throw new HistoryRequestError('Số trang phải là số nguyên dương.');
  return parsed;
}

function parseLimit(value: unknown): number {
  const parsed = helperFunctions.parsePositiveInt(value, 50, 200);
  if (parsed === null) throw new HistoryRequestError('Số dòng mỗi trang phải là số nguyên dương.');
  return parsed;
}

function parseDeliveryHistoryQuery(query: Record<string, unknown>) {
  const page = parsePage(query.page);
  const limit = parseLimit(query.limit);

  return {
    page,
    limit,
    skip: (page - 1) * limit,
    sortField: helperFunctions.sortField(query.sortField, DELIVERY_SORT_FIELDS, 'registeredAt'),
    sortDir: helperFunctions.sortDir(query.sortDir),
    from: parseOptionalDate(query.from, 'Ngày bắt đầu'),
    to: parseOptionalDate(query.to, 'Ngày kết thúc', true),
    finalStatus: parseEnum(query.finalStatus, Object.values(DeliveryHistoryFinalStatus), 'Trạng thái kết thúc'),
    receivingUnit: helperFunctions.stringValue(query.receivingUnit)?.trim().toUpperCase() as ReceivingUnitCode | undefined,
    goodsType: parseEnum(query.goodsType, Object.values(GoodsType), 'Loại hàng'),
    vehicleType: parseEnum(query.vehicleType, Object.values(VehicleType), 'Loại xe'),
    search: helperFunctions.stringValue(query.search),
  };
}

function parseAuditHistoryQuery(query: Record<string, unknown>) {
  const page = parsePage(query.page);
  const limit = parseLimit(query.limit);

  return {
    page,
    limit,
    skip: (page - 1) * limit,
    sortField: helperFunctions.sortField(query.sortField, AUDIT_SORT_FIELDS, 'createdAt'),
    sortDir: helperFunctions.sortDir(query.sortDir),
    from: parseOptionalDate(query.from, 'Ngày bắt đầu'),
    to: parseOptionalDate(query.to, 'Ngày kết thúc', true),
    actorType: parseEnum(query.actorType, Object.values(AuditActorType), 'Loại người thao tác'),
    action: helperFunctions.stringValue(query.action),
    targetType: helperFunctions.stringValue(query.targetType),
    search: helperFunctions.stringValue(query.search),
  };
}

function parseRegistrationHistoryQuery(query: Record<string, unknown>) {
  const page = parsePage(query.page);
  const limit = parseLimit(query.limit);

  return {
    page,
    limit,
    skip: (page - 1) * limit,
    sortField: helperFunctions.sortField(query.sortField, REGISTRATION_SORT_FIELDS, 'registeredAt'),
    sortDir: helperFunctions.sortDir(query.sortDir),
    from: parseOptionalDate(query.from, 'Ngày bắt đầu'),
    to: parseOptionalDate(query.to, 'Ngày kết thúc', true),
    status: parseEnum(query.status, REGISTRATION_STATUSES, 'Trạng thái đăng ký'),
    receivingUnit: helperFunctions.stringValue(query.receivingUnit)?.trim().toUpperCase() as ReceivingUnitCode | undefined,
    vehicleType: parseEnum(query.vehicleType, Object.values(VehicleType), 'Loại xe'),
    search: helperFunctions.stringValue(query.search),
  };
}

export const HistoryFormRequest = {
  parseDeliveryHistoryQuery,
  parseAuditHistoryQuery,
  parseRegistrationHistoryQuery,
};
