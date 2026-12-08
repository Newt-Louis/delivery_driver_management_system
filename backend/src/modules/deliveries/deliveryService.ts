import { ReceivingUnit, type ReceivingUnit as ReceivingUnitCode } from '../../domain/unitCodes';
import { DeliveryHistoryEventType, DeliveryHistoryFinalStatus, DeliveryStatus, GoodsType, Prisma, RegistrationSource } from '@prisma/client';
import type { AuthUser } from '../../middleware/auth';
import { prisma } from '../../lib/prisma';
import { formatVNDate, getVNDateKey, isScheduledForToday } from '../../lib/dateVN';
import { emitDeliveryCalled, emitDeliveryCompleted, emitQueueUpdated, emitSlotUpdated, type SocketScope } from '../../socket';
import { recordAuditLog, systemActor, userActor } from '../../services/auditLog';
import { triggerAutoAssign, triggerAutoAssignForReleasedSlot } from '../../services/autoAssign';
import { checkInDelivery } from '../../services/checkInDelivery';
import { canOverrideDeliveryWindow } from '../../services/deliveryWindowPolicy';
import { cancelDelivery, completeDelivery } from '../../services/deliveryLifecycle';
import { manualCallDelivery, manualCallResultIsSuccess } from '../../services/manualCallDelivery';
import { getScopeForDelivery } from '../../services/realtimeScope';
import { MANUAL_REGISTRATION_ROLES, roleHasUnitOperationScope } from '../../domain/permissions';
import { assertCanAccessOperationalLocation, assertCanOperateUnit } from '../../domain/permissionAssertions';
import { reserveRegistrationCode } from '../../services/registrationSequence';
import { emitTrackUpdated, emitTrackUpdatesForScope } from '../../services/trackRealtime';
import { getUserUnitPermissions } from '../../services/unitPermission';
import { sendPushToDelivery } from '../../services/webPush';
import { formatTicketCode } from '../../routes/track';
import { archiveDelivery } from '../history/archiveService';
import { countCallHistoryEvents } from '../history/historyRepository';
import { recordDeliveryEvent } from '../history/historyService';
import { domainError } from '../shared/domainError';
import { detectRegistrationDevice, truncateUserAgent, type RegistrationRequestContext } from '../registrationHistory/deviceDetection';
import * as registrationHistoryRepository from '../registrationHistory/registrationHistoryRepository';
import { isValidVehiclePlate, vehiclePlateFormatMessage } from '../../domain/vehiclePlate';
import { DRIVER_PHONE_FORMAT_MESSAGE, isValidDriverPhone } from '../../domain/driverPhone';
import { orderCodeNotFoundInLocation, verifyQuickRegistrationToken } from './quickRegistrationService';
import { assertQuickRegistrationDate, assertRegistrationDateIsToday } from './quickRegistrationPolicy';
import { generateManualRegistrationCode } from './manualRegistrationCode';
import type { CheckInLookupPayload, RegisterDeliveryPayload } from './deliveryFormRequest';
import * as deliveryRepository from './deliveryRepository';
import { toPublicQueue } from '../../domain/publicDeliveryView';
import { compareSlotsForDisplay } from '../../domain/slotCode';
import { ACTIVE_SLOT_DELIVERY_STATUSES, MANUAL_SLOT_STATUSES } from '../../services/slotState';

const DELIVERY_UNIT_CONFIG_SELECT = {
  id: true,
  unit: true,
  businessLocationId: true,
  displayName: true,
  shortName: true,
  icon: true,
  logoUrl: true,
  primaryColor: true,
} as const;

export function createManualRegistrationCode() {
  return { code: generateManualRegistrationCode(), deliveryDate: getVNDateKey() };
}

async function assertUnitPermission(
  user: AuthUser | undefined,
  delivery: { receivingUnit: ReceivingUnitCode; unitConfigId?: string | null },
  operation: 'checkin' | 'receiving',
) {
  if (!user) throw domainError.unauthorized();
  if (!roleHasUnitOperationScope(user.role)) return;

  if (!user.businessLocationId) {
    throw domainError.forbidden('Tài khoản chưa được gán khu vực hoạt động.');
  }

  const allowedUnits = await getUserUnitPermissions(user.id);
  const allowed = allowedUnits.some((unit) => (
    unit.businessLocationId === user.businessLocationId
    && (
      (delivery.unitConfigId ? unit.id === delivery.unitConfigId : false)
      || (!delivery.unitConfigId && unit.unit === delivery.receivingUnit)
    )
  ));

  if (!allowed) {
    throw domainError.forbidden('Bạn không có quyền thao tác trên đơn vị này.', {
      receivingUnit: delivery.receivingUnit,
      unitConfigId: delivery.unitConfigId,
    });
  }
}

async function ensureDeliveryAccess(
  user: AuthUser | undefined,
  delivery: { receivingUnit: ReceivingUnitCode; unitConfigId?: string | null; assignedSlotId?: string | null },
  operation: 'checkin' | 'receiving',
) {
  const scope = await getScopeForDelivery(delivery);
  assertCanAccessOperationalLocation(user, scope.businessLocationId);
  await assertUnitPermission(user, delivery, operation);
  return scope;
}

function isSundayDeliveryDate(requestedTime?: Date | null, deliveryDate?: string): boolean {
  const dateKey = requestedTime ? getVNDateKey(requestedTime) : deliveryDate;
  if (!dateKey) return false;
  const [year, month, day] = dateKey.split('-').map(Number);
  if (!year || !month || !day) return false;
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay() === 0;
}

function duplicateRegistration(vehiclePlate: string): never {
  throw domainError.conflict(
    `Xe ${vehiclePlate} đã check-in hoặc có lượt giao hàng chưa thể đăng ký lại trong ngày. Vui lòng liên hệ nhân viên hỗ trợ.`,
    'Duplicate',
  );
}

function vehiclePlateExists(): never {
  throw domainError.conflict('Biển số xe đã tồn tại!', 'VehiclePlateExists');
}

function duplicateRegistrationLockKey(args: {
  businessLocationId: string;
  vehiclePlate: string;
  requestedTime: Date | null;
  deliveryDate?: string;
}) {
  const day = args.requestedTime ?? deliveryRepository.parseDeliveryDate(args.deliveryDate) ?? new Date();
  return [
    'registration-duplicate',
    args.businessLocationId,
    deliveryRepository.localDateKey(day),
    args.vehiclePlate,
  ].join(':');
}

function parseRequestedTime(value: string | undefined, deliveryDate?: string): Date | null {
  const requestedTime = value ? new Date(value) : deliveryRepository.parseDeliveryDateStartVN(deliveryDate);
  if (requestedTime && Number.isNaN(requestedTime.getTime())) {
    throw domainError.badRequest('Thoi gian giao hang khong hop le');
  }
  return requestedTime;
}

export async function autoDispatch(unit: ReceivingUnitCode, user: AuthUser | undefined, scope?: SocketScope) {
  if (!user?.businessLocationId || scope?.businessLocationId !== user.businessLocationId) {
    throw domainError.forbidden('Không thể xác định khu vực vận hành hiện tại.');
  }
  const unitConfig = await prisma.unitConfig.findFirst({
    where: {
      businessLocationId: user.businessLocationId,
      unit,
      isActive: true,
      ...(scope.unitConfigId ? { id: scope.unitConfigId } : {}),
    },
    select: { id: true },
  });
  if (!unitConfig) throw domainError.notFound('Đơn vị không thuộc khu vực vận hành hiện tại.');
  await assertUnitPermission(user, { receivingUnit: unit, unitConfigId: unitConfig.id }, 'receiving');

  const called = await triggerAutoAssign(unit, {
    businessLocationId: user.businessLocationId,
    unitConfigId: unitConfig.id,
  });
  return {
    called,
    message: called > 0 ? `Đã điều phối ${called} xe vào vị trí` : 'Không có xe nào phù hợp để điều phối',
  };
}

export async function registerDelivery(body: RegisterDeliveryPayload, context: RegistrationRequestContext = {}, actor?: AuthUser) {
  const vehiclePlate = deliveryRepository.normalizeVehiclePlate(body.vehiclePlate);
  if (!vehiclePlate) {
    throw domainError.badRequest('Vui lòng nhập biển số xe.', 'VehiclePlateRequired');
  }
  if (!isValidVehiclePlate(vehiclePlate, body.vehicleType)) {
    throw domainError.badRequest(vehiclePlateFormatMessage(body.vehicleType), 'InvalidVehiclePlate');
  }

  const driverPhone = deliveryRepository.normalizeDriverPhone(body.driverPhone);
  const poNumber = body.poNumber?.trim() ?? '';
  const normalizedOrderCode = deliveryRepository.normalizeOrderCode(poNumber);
  const quickVerification = verifyQuickRegistrationToken(body.quickVerificationToken);
  if (body.goodsType === GoodsType.AUTO_WAREHOUSE) {
    throw domainError.badRequest('Vui lòng chọn loại hàng giao thực tế. Kho tự động được xác định theo mã nhà cung cấp.', 'InvalidRegistrationGoodsType');
  }
  if (body.quickVerificationToken && (!quickVerification || body.manualRegistration)) {
    throw domainError.badRequest('Mã xác thực không hợp lệ hoặc đã hết hạn. Vui lòng kiểm tra lại mã.', 'QuickVerificationRequired');
  }
  if (!quickVerification) {
    if (!actor) throw domainError.unauthorized();
    if (!MANUAL_REGISTRATION_ROLES.includes(actor.role)) throw domainError.forbidden('Bạn không có quyền đăng ký thủ công.');
    assertCanAccessOperationalLocation(actor, body.businessLocationId);
    if (body.unitConfigId) assertCanOperateUnit(actor, body.unitConfigId);
  }
  if (!isValidDriverPhone(driverPhone)) {
    throw domainError.badRequest(DRIVER_PHONE_FORMAT_MESSAGE, 'InvalidDriverPhone');
  }
  const quickVerifiedOrderCode = quickVerification
    ? deliveryRepository.normalizeOrderCode(quickVerification.orderCode)
    : undefined;
  if (quickVerification && quickVerifiedOrderCode !== normalizedOrderCode) {
    throw domainError.badRequest('Thông tin đăng ký không khớp với lượt kiểm tra mã. Vui lòng kiểm tra lại mã.');
  }

  const deliveryDate = body.deliveryDate ?? getVNDateKey();
  const requestedTime = parseRequestedTime(body.requestedTime, deliveryDate);
  assertRegistrationDateIsToday(deliveryDate, requestedTime);
  if (quickVerification) assertQuickRegistrationDate(body.deliveryDate, requestedTime, quickVerification.deliveryDate);
  // Quick registration: the verified code must belong to the location sent now (the driver's
  // selection). Guards against payloads edited after verification (devtools, Postman...).
  if (quickVerification && quickVerification.businessLocationId !== body.businessLocationId) {
    throw orderCodeNotFoundInLocation(quickVerification.kind);
  }
  const unitConfig = await deliveryRepository.resolveRegistrationUnitConfig({
    receivingUnit: body.receivingUnit,
    unitConfigId: body.unitConfigId,
    businessLocationId: body.businessLocationId,
  });
  if (!unitConfig) {
    throw domainError.badRequest('Đơn vị nhận hàng không thuộc khu vực đã chọn hoặc đã bị tắt.');
  }
  if (!quickVerification) assertCanOperateUnit(actor, unitConfig.id);
  if (quickVerification) {
    if (
      quickVerification.unitConfigId !== unitConfig.id
      || quickVerification.businessLocationId !== unitConfig.businessLocationId
      || quickVerification.receivingUnit !== body.receivingUnit
      || (quickVerification.kind !== 'CONSTRUCTION' && quickVerification.goodsType !== body.goodsType)
      || (quickVerification.deliveryDate && quickVerification.deliveryDate !== body.deliveryDate)
    ) {
      throw domainError.badRequest('Thông tin đăng ký không khớp với lượt kiểm tra mã. Vui lòng kiểm tra lại mã.');
    }
  }

  let resolvedGoodsType: GoodsType = body.goodsType;
  let resolvedVendorCode: string | undefined;
  if (body.vendorCode?.trim()) {
    const normalized = body.vendorCode.toUpperCase().trim();
    const awv = await deliveryRepository.findAutoWarehouseVendor(normalized, body.receivingUnit, unitConfig.id);
    if (awv) {
      resolvedGoodsType = GoodsType.AUTO_WAREHOUSE;
      resolvedVendorCode = normalized;
    } else {
      resolvedVendorCode = normalized;
    }
  }

  if (
    unitConfig.sundayFreshFoodOnly
    && isSundayDeliveryDate(requestedTime, deliveryDate)
    && body.goodsType !== GoodsType.FRESH_FOOD
  ) {
    throw domainError.unprocessable('Chủ nhật chỉ nhận hàng bảo quản nhiệt độ', 'SundayFreshFoodOnly');
  }

  const registrationSource = quickVerification ? RegistrationSource.QUICK : RegistrationSource.MANUAL;
  const auditActor = actor ? userActor(actor) : systemActor('public-register');
  const deviceType = detectRegistrationDevice(context);
  const userAgent = truncateUserAgent(context.userAgent);

  const result = await deliveryRepository.prisma.$transaction(async (tx) => {
    const businessLocationId = unitConfig.businessLocationId;
    const duplicateLockKey = duplicateRegistrationLockKey({ businessLocationId, vehiclePlate, requestedTime, deliveryDate });
    await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(${deliveryRepository.advisoryLockId(duplicateLockKey)})`);
    const matches = await deliveryRepository.findDuplicateRegistration({ vehiclePlate, businessLocationId, requestedTime, deliveryDate, client: tx });
    if (matches.length > 1) {
      throw domainError.conflict('Có nhiều lượt đăng ký cùng biển số trong khu vực hôm nay. Vui lòng liên hệ nhân viên hỗ trợ.', 'DuplicateRegistrationData');
    }
    // Lượt REGISTERED chưa check-in cùng biển số, khu vực, ngày và cùng mã
    // PO/Thi Công sẽ bị thay thế bằng lượt mới; khác mã thì chặn.
    let previous: (typeof matches)[number] | undefined = matches[0];
    if (previous) {
      await tx.$queryRaw(Prisma.sql`SELECT id FROM delivery_registrations WHERE id = ${previous.id} FOR UPDATE`);
      previous = await tx.deliveryRegistration.findUnique({ where: { id: previous.id } }) ?? undefined;
      if (previous && (previous.status === DeliveryStatus.COMPLETED || previous.status === DeliveryStatus.CANCELLED)) previous = undefined;
      else if (previous && (previous.status !== DeliveryStatus.REGISTERED || previous.checkinTime)) return duplicateRegistration(vehiclePlate);
      else if (previous && deliveryRepository.normalizeOrderCode(previous.poNumber ?? '') !== normalizedOrderCode) return vehiclePlateExists();
    }
    const { start, end } = deliveryRepository.localDayRange(requestedTime ?? new Date());
    const archivedBlocked = await tx.deliveryHistory.findFirst({
      where: {
        businessLocationId, vehiclePlate,
        finalStatus: { in: ['EXPIRED', 'INCOMPLETED'] },
        OR: [{ requestedTime: { gte: start, lt: end } }, { requestedTime: null, registeredAt: { gte: start, lt: end } }],
      },
      select: { id: true },
    });
    if (archivedBlocked) return duplicateRegistration(vehiclePlate);

    if (previous) {
      if (!quickVerification) assertCanOperateUnit(actor, previous.unitConfigId);
      // Bằng chứng của lượt cũ nằm ở registration_history; event REGISTERED
      // và push subscription của mã cũ không còn ý nghĩa sau khi xóa dòng.
      await tx.deliveryHistoryEvent.deleteMany({ where: { deliveryRegistrationId: previous.id } });
      await tx.pushSubscription.deleteMany({ where: { deliveryCode: previous.registrationCode } });
      await tx.deliveryRegistration.delete({ where: { id: previous.id } });
    }

    const registrationCode = await reserveRegistrationCode(tx, {
      unitConfigId: unitConfig.id,
      businessLocationCode: unitConfig.businessLocation.code,
      receivingUnit: body.receivingUnit,
    });

    assertRegistrationDateIsToday(deliveryDate, requestedTime);
    if (quickVerification) assertQuickRegistrationDate(body.deliveryDate, requestedTime, quickVerification.deliveryDate);
    const created = await tx.deliveryRegistration.create({
      data: {
        registrationCode,
        vendorName: body.vendorName,
        driverName: body.driverName,
        driverPhone,
        vehiclePlate,
        vehicleType: body.vehicleType,
        receivingUnit: body.receivingUnit,
        unitConfigId: unitConfig.id,
        goodsType: resolvedGoodsType,
        originalGoodsType: body.goodsType,
        unitGoodsTypeId: body.unitGoodsTypeId || null,
        poNumber: poNumber || null,
        vendorCode: resolvedVendorCode ?? null,
        requestedTime,
        autoWarehouse: resolvedGoodsType === GoodsType.AUTO_WAREHOUSE,
        note: body.note ?? null,
      },
    });

    await recordDeliveryEvent(created, {
      ...auditActor,
      eventType: DeliveryHistoryEventType.REGISTERED,
      toStatus: created.status,
      occurredAt: created.createdAt,
      message: 'Đăng ký giao hàng',
    }, tx);
    await registrationHistoryRepository.recordRegistration(tx, created, {
      businessLocationId,
      registrationSource,
      deviceType,
      userAgent,
    });

    if (previous) {
      await registrationHistoryRepository.markSuperseded(tx, previous, {
        businessLocationId,
        replacement: created,
        supersededAt: created.createdAt,
      });
      await recordAuditLog({
        ...auditActor, action: 'delivery.registration_superseded', targetType: 'DeliveryRegistration', targetId: created.id,
        businessLocationId, unitConfigId: unitConfig.id,
        before: { registrationCode: previous.registrationCode, unitConfigId: previous.unitConfigId, receivingUnit: previous.receivingUnit, vehicleType: previous.vehicleType, goodsType: previous.goodsType, poNumber: previous.poNumber },
        after: { registrationCode: created.registrationCode, unitConfigId: created.unitConfigId, receivingUnit: created.receivingUnit, vehicleType: created.vehicleType, goodsType: created.goodsType, poNumber: created.poNumber },
        metadata: { vehiclePlate },
      }, tx);
    }

    return { delivery: created, previousUnitConfigId: previous?.unitConfigId ?? null };
  });

  // A new registration changes dashboard totals and upcoming deliveries even
  // though it has not entered the waiting queue yet.
  const scope = { businessLocationId: unitConfig.businessLocationId, unitConfigId: unitConfig.id };
  const unitIds = new Set([unitConfig.id, result.previousUnitConfigId].filter((id): id is string => Boolean(id)));
  for (const unitConfigId of unitIds) {
    const changedScope = { ...scope, unitConfigId };
    emitQueueUpdated(changedScope);
  }
  return result.delivery;
}

export function listDeliveries(args: Parameters<typeof deliveryRepository.listDeliveries>[0]) {
  return deliveryRepository.listDeliveries(args);
}

// Public endpoint (GET /api/deliveries/queue): only the allow-listed projection may leave the server.
export async function getQueue(scope?: SocketScope) {
  return toPublicQueue(await deliveryRepository.getFullQueue(scope));
}

async function assertRegistrationNotSuperseded(registrationCode: string, businessLocationId: string) {
  const superseded = await registrationHistoryRepository.findSupersededRegistration(registrationCode.trim().toUpperCase(), businessLocationId);
  if (!superseded) return;
  const supersededAt = deliveryRepository.localTimeKey(superseded.supersededAt);
  const replacement = superseded.current
    ? `lượt đăng ký mới ${superseded.current.registrationCode} (lúc ${deliveryRepository.localTimeKey(superseded.current.registeredAt)})`
    : 'lượt đăng ký mới hơn';
  throw domainError.conflict(
    `Mã ${superseded.registrationCode} đã bị thay thế lúc ${supersededAt} bởi ${replacement}. `
      + `Biển số ${superseded.vehiclePlate} đã đăng ký ${superseded.registrationCount} lần trong ngày. Vui lòng tra theo biển số hoặc dùng mã mới nhất.`,
    'RegistrationSuperseded',
    {
      registrationCode: superseded.registrationCode,
      vehiclePlate: superseded.vehiclePlate,
      supersededAt: superseded.supersededAt.toISOString(),
      currentRegistrationCode: superseded.current?.registrationCode ?? null,
      registrationCount: superseded.registrationCount,
    },
  );
}

export async function checkInLookup(body: CheckInLookupPayload, user: AuthUser | undefined) {
  const { registrationCode, vehiclePlate, overrideDeliveryWindow } = body;
  if (!registrationCode && !vehiclePlate) {
    throw domainError.badRequest('Vui lòng nhập biển số hoặc mã đăng ký');
  }

  if (!user?.businessLocationId) throw domainError.forbidden('Không thể xác định khu vực vận hành hiện tại.');
  const delivery = await deliveryRepository.findDeliveryByLookup({ registrationCode, vehiclePlate, businessLocationId: user.businessLocationId });
  if (!delivery && registrationCode) await assertRegistrationNotSuperseded(registrationCode, user.businessLocationId);
  if (!delivery) throw domainError.notFound('Không tìm thấy lượt đăng ký.');

  await ensureDeliveryAccess(user, delivery, 'checkin');

  if (delivery.status === DeliveryStatus.WAITING) return delivery;
  if (delivery.status !== DeliveryStatus.REGISTERED) {
    throw domainError.badRequest(
      `Xe ${delivery.vehiclePlate} đang ở trạng thái ${delivery.status}.`,
      'Không thể check-in',
      { delivery },
    );
  }

  if (!isScheduledForToday(delivery.requestedTime)) {
    throw domainError.badRequest(`Lượt này được lên lịch vào ${formatVNDate(delivery.requestedTime!)}. Chỉ check-in đúng ngày.`);
  }

  const checkInResult = await checkInDelivery({
    deliveryId: delivery.id,
    expectedUnitConfigId: delivery.unitConfigId,
    resultArgs: { include: { assignedSlot: true, unitConfig: { select: DELIVERY_UNIT_CONFIG_SELECT } } },
    actor: userActor(user),
    deliveryWindow: { allowOverride: canOverrideDeliveryWindow(user?.role), override: Boolean(overrideDeliveryWindow) },
  });

  if (!checkInResult.delivery) throw domainError.notFound('Không tìm thấy lượt đăng ký.');

  const { delivery: updated } = checkInResult;
  if (updated.status !== DeliveryStatus.WAITING) {
    throw domainError.conflict(
      `Xe ${updated.vehiclePlate} đang ở trạng thái ${updated.status}.`,
      'Không thể check-in',
      { delivery: updated },
    );
  }

  if (checkInResult.checkedIn) {
    const scope = await getScopeForDelivery(updated);
    await recordAuditLog({
      ...userActor(user),
      action: 'delivery.check_in',
      targetType: 'DeliveryRegistration',
      targetId: updated.id,
      businessLocationId: scope.businessLocationId,
      unitConfigId: scope.unitConfigId,
      after: {
        status: updated.status,
        registrationCode: updated.registrationCode,
        vehiclePlate: updated.vehiclePlate,
        ticketNumber: updated.ticketNumber,
      },
      metadata: {
        source: 'deliveries.check-in-lookup',
        ...(checkInResult.deliveryWindowOverride ? { deliveryWindowOverride: true, deliveryWindows: checkInResult.deliveryWindowOverride.windows } : {}),
      },
    });
    sendPushToDelivery(updated.registrationCode, {
      status: 'WAITING', occurredAt: updated.checkinTime?.toISOString(),
      title: 'Check-in thành công', body: `Xe ${updated.vehiclePlate} đã vào hàng chờ.`,
      url: `/track/${updated.registrationCode}`,
    }).catch(console.error);
    emitQueueUpdated(scope);
    emitTrackUpdatesForScope(scope).catch(console.error);
    triggerAutoAssign(updated.receivingUnit, scope).catch(console.error);
  }

  return updated;
}

export async function getDeliveryDetails(id: string, user: AuthUser | undefined) {
  const delivery = await deliveryRepository.findDeliveryDetail(id);
  if (!delivery) throw domainError.notFound('Not found');

  await ensureDeliveryAccess(user, delivery, 'checkin');

  // Timeline (historyEvents) intentionally not included: the dashboard detail panel no longer shows it.
  const callCount = await countCallHistoryEvents(delivery.id);
  return { ...delivery, callCount };
}

export async function checkInById(id: string, user: AuthUser | undefined, body: { overrideDeliveryWindow?: boolean } = {}) {
  const { overrideDeliveryWindow } = body;
  const delivery = await deliveryRepository.findDeliveryWithSlot(id);
  if (!delivery) throw domainError.notFound('Not found');

  await ensureDeliveryAccess(user, delivery, 'checkin');

  if (delivery.status === DeliveryStatus.WAITING) return delivery;
  if (delivery.status !== DeliveryStatus.REGISTERED) {
    throw domainError.badRequest('Cannot check in delivery in current status', 'Cannot check in delivery in current status', { delivery });
  }

  if (!isScheduledForToday(delivery.requestedTime)) {
    throw domainError.badRequest(`Lượt này được lên lịch vào ${formatVNDate(delivery.requestedTime!)}. Chỉ check-in đúng ngày.`);
  }

  const checkInResult = await checkInDelivery({
    deliveryId: delivery.id,
    expectedUnitConfigId: delivery.unitConfigId,
    resultArgs: { include: { assignedSlot: true, unitConfig: { select: DELIVERY_UNIT_CONFIG_SELECT } } },
    actor: userActor(user),
    deliveryWindow: { allowOverride: canOverrideDeliveryWindow(user?.role), override: Boolean(overrideDeliveryWindow) },
  });

  if (!checkInResult.delivery) throw domainError.notFound('Not found');

  const { delivery: updated } = checkInResult;
  if (updated.status !== DeliveryStatus.WAITING) {
    throw domainError.conflict('Cannot check in delivery in current status', 'Cannot check in delivery in current status', { delivery: updated });
  }

  if (checkInResult.checkedIn) {
    const scope = await getScopeForDelivery(updated);
    await recordAuditLog({
      ...userActor(user),
      action: 'delivery.check_in',
      targetType: 'DeliveryRegistration',
      targetId: updated.id,
      businessLocationId: scope.businessLocationId,
      unitConfigId: scope.unitConfigId,
      after: {
        status: updated.status,
        registrationCode: updated.registrationCode,
        vehiclePlate: updated.vehiclePlate,
        ticketNumber: updated.ticketNumber,
      },
      metadata: {
        source: 'deliveries.id-check-in',
        ...(checkInResult.deliveryWindowOverride ? { deliveryWindowOverride: true, deliveryWindows: checkInResult.deliveryWindowOverride.windows } : {}),
      },
    });
    sendPushToDelivery(updated.registrationCode, {
      status: 'WAITING', occurredAt: updated.checkinTime?.toISOString(),
      title: 'Check-in thành công', body: `Xe ${updated.vehiclePlate} đã vào hàng chờ.`,
      url: `/track/${updated.registrationCode}`,
    }).catch(console.error);
    emitQueueUpdated(scope);
    emitTrackUpdatesForScope(scope).catch(console.error);
    triggerAutoAssign(updated.receivingUnit, scope).catch(console.error);
  }
  return updated;
}

const BORROWABLE_SLOT_UNIT_SELECT = {
  id: true,
  unit: true,
  displayName: true,
  shortName: true,
  icon: true,
  logoUrl: true,
  primaryColor: true,
  businessLocationId: true,
} as const;

/**
 * Slots the operator may call a WAITING delivery into ("Mượn slot" popup).
 * Not filtered by the operator's unit scope: borrowing is agreed offline, so every slot of the
 * same vehicle type in the delivery's BusinessLocation is a candidate. Grouping mirrors the
 * rules enforced later by manualCallDelivery() so the popup never offers a slot that the call would reject:
 *  - sameUnit:   slot.assignedUnit === delivery.receivingUnit and active count < maxCapacity
 *  - otherUnits: different unit and no active delivery at all
 * Vehicle type: exact match (VehicleType only has TRUCK and MOTORBIKE).
 */
export async function getBorrowableSlots(id: string, user: AuthUser | undefined) {
  const delivery = await prisma.deliveryRegistration.findUnique({
    where: { id },
    select: { id: true, status: true, receivingUnit: true, unitConfigId: true, assignedSlotId: true, vehicleType: true },
  });
  if (!delivery) throw domainError.notFound('Not found');
  const scope = await ensureDeliveryAccess(user, delivery, 'receiving');
  if (!scope.businessLocationId) throw domainError.forbidden('Không thể xác định khu vực của lượt giao hàng.');
  if (delivery.status !== DeliveryStatus.WAITING) {
    throw domainError.conflict('Chỉ mượn slot cho xe đang chờ (WAITING).', 'InvalidStatus');
  }

  const baseWhere: Prisma.SlotWhereInput = {
    isActive: true,
    status: { notIn: MANUAL_SLOT_STATUSES },
    zone: { unitConfig: { businessLocationId: scope.businessLocationId, isActive: true } },
  };
  const vehicleType = delivery.vehicleType;

  const slots = await prisma.slot.findMany({
    where: { ...baseWhere, vehicleType },
    select: {
      id: true,
      name: true,
      assignedUnit: true,
      vehicleType: true,
      maxCapacity: true,
      zone: { select: { id: true, code: true, name: true, unitConfig: { select: BORROWABLE_SLOT_UNIT_SELECT } } },
      _count: { select: { deliveries: { where: { status: { in: ACTIVE_SLOT_DELIVERY_STATUSES } } } } },
    },
  });

  const toItem = (slot: (typeof slots)[number]) => ({
    id: slot.id,
    name: slot.name,
    vehicleType: slot.vehicleType,
    maxCapacity: slot.maxCapacity,
    activeCount: slot._count.deliveries,
    zone: { id: slot.zone.id, code: slot.zone.code, name: slot.zone.name },
    unitConfig: slot.zone.unitConfig,
  });
  const sorted = [...slots].sort(compareSlotsForDisplay);
  return {
    deliveryId: delivery.id,
    vehicleType,
    sameUnit: sorted
      .filter((slot) => slot.assignedUnit === delivery.receivingUnit && slot._count.deliveries < slot.maxCapacity)
      .map(toItem),
    otherUnits: sorted
      .filter((slot) => slot.assignedUnit !== delivery.receivingUnit && slot._count.deliveries === 0)
      .map(toItem),
  };
}

export async function callDelivery(id: string, slotId: string, user: AuthUser | undefined) {
  const preDelivery = await deliveryRepository.findDeliveryForLifecycleScope(id);
  if (!preDelivery) throw domainError.notFound('Not found');
  await ensureDeliveryAccess(user, preDelivery, 'receiving');

  const targetSlot = await prisma.slot.findUnique({
    where: { id: slotId },
    select: {
      zone: {
        select: {
          unitConfigId: true,
          unitConfig: { select: { businessLocationId: true } },
        },
      },
    },
  });
  if (!targetSlot) throw domainError.notFound('Slot not found');
  assertCanAccessOperationalLocation(user, targetSlot.zone.unitConfig.businessLocationId);
  // No unit permission check on the target slot: "Mượn slot" lets an operator of the delivery's unit
  // call it into another unit's slot in the same BusinessLocation (agreed offline, no approval).
  // Permission on the delivery's own unit is enforced by ensureDeliveryAccess above; same-location,
  // capacity and the "cross-unit slot must be empty" rule are enforced in manualCallDelivery().

  const result = await manualCallDelivery({
    deliveryId: id,
    slotId,
    calledByUserId: user!.id,
    recallOnly: user?.role === 'RECEIVING',
    actor: userActor(user),
  });

  // TODO(anti-spam): khi slotId trùng slot hiện tại của xe CALLED, manualCallDelivery trả `recalled`
  // ("Gọi lại" trên dashboard): mỗi lần gọi đều ghi event RECALLED, emit socket và gửi web push.
  // Chưa có cơ chế chống spam/bot toàn cục (rate limit theo user + delivery, cooldown) cho thao tác
  // phát thông báo này. Lưu ý: RECALLED cũng đặt lại mốc đếm của job auto-cancel-called-no-show.
  // Sẽ thảo luận và làm thành tính năng riêng.

  if (result.outcome === 'delivery_not_found') throw domainError.notFound(result.message);
  if (result.outcome === 'slot_not_found') {
    throw domainError.notFound(result.message, { delivery: result.delivery });
  }

  if (!manualCallResultIsSuccess(result)) {
    const details = { delivery: result.delivery, slot: result.slot };
    if (result.outcome === 'invalid_status') {
      if (user?.role === 'RECEIVING') throw domainError.forbidden(result.message);
      throw domainError.conflict(result.message, result.message, details);
    }
    throw domainError.badRequest(result.message, result.message, details);
  }

  const { delivery, slot, message } = result;
  if (result.historyEventCreated) {
    const callCount = await countCallHistoryEvents(delivery.id);
    const scope = await getScopeForDelivery({ ...delivery, assignedSlotId: slot.id });
    await recordAuditLog({
      ...userActor(user),
      action: 'delivery.manual_call',
      targetType: 'DeliveryRegistration',
      targetId: delivery.id,
      businessLocationId: scope.businessLocationId,
      unitConfigId: delivery.unitConfigId ?? scope.unitConfigId,
      after: {
        status: delivery.status,
        registrationCode: delivery.registrationCode,
        vehiclePlate: delivery.vehiclePlate,
        assignedSlotId: slot.id,
        calledTime: delivery.calledTime?.toISOString() ?? null,
      },
      metadata: {
        slotId: slot.id,
        slotCode: slot.code,
        slotAssignedUnit: slot.assignedUnit,
        crossUnitSlot: slot.assignedUnit !== delivery.receivingUnit,
        source: 'deliveries.manual-call',
      },
    });
    emitDeliveryCalled({
      id: delivery.id,
      vehiclePlate: delivery.vehiclePlate,
      slotName: slot.name,
      message,
      receivingUnit: delivery.receivingUnit,
      callCount,
      ticketCode: delivery.ticketNumber
        ? formatTicketCode(delivery.receivingUnit, delivery.vehicleType, delivery.ticketNumber)
        : undefined,
    }, scope);
    emitQueueUpdated(scope);
    emitSlotUpdated(scope);
    emitTrackUpdatesForScope(scope).catch(console.error);
    sendPushToDelivery(delivery.registrationCode, {
      status: 'CALLED', occurredAt: result.notificationOccurredAt.toISOString(),
      title: `Mời xe vào ${slot.name}`,
      body: `Xe ${delivery.vehiclePlate} — Vui lòng di chuyển vào ${slot.name} ngay.`,
      tag: 'delivery-called-manual',
      url: `/track/${delivery.registrationCode}`,
    }).catch(console.error);
  }

  return delivery;
}

export async function startReceiving(id: string, user: AuthUser | undefined) {
  const delivery = await deliveryRepository.findDelivery(id);
  if (!delivery) throw domainError.notFound('Not found');

  await ensureDeliveryAccess(user, delivery, 'receiving');

  if (delivery.status !== DeliveryStatus.CALLED) {
    if (user?.role === 'RECEIVING') throw domainError.forbidden('Chỉ được bắt đầu nhận khi xe đang được gọi.');
    throw domainError.badRequest('Delivery must be in CALLED status');
  }

  const newStatus = delivery.autoWarehouse ? DeliveryStatus.AUTO_WAREHOUSE_RECEIVING : DeliveryStatus.RECEIVING;
  const [updated] = await deliveryRepository.startReceivingDelivery(id, newStatus);
  if (!updated) throw domainError.conflict('Lượt giao không còn ở trạng thái đang gọi.');
  await recordDeliveryEvent(updated, {
    ...userActor(user),
    eventType: newStatus === DeliveryStatus.AUTO_WAREHOUSE_RECEIVING
      ? DeliveryHistoryEventType.AUTO_WAREHOUSE_RECEIVING_STARTED
      : DeliveryHistoryEventType.RECEIVING_STARTED,
    fromStatus: delivery.status,
    toStatus: updated.status,
    occurredAt: updated.receivingStartTime ?? new Date(),
    message: 'Bắt đầu nhận hàng',
  });

  const scope = await getScopeForDelivery(updated);
  await recordAuditLog({
    ...userActor(user),
    action: 'delivery.start_receiving',
    targetType: 'DeliveryRegistration',
    targetId: updated.id,
    businessLocationId: scope.businessLocationId,
    unitConfigId: updated.unitConfigId ?? scope.unitConfigId,
    before: { status: delivery.status },
    after: {
      status: updated.status,
      registrationCode: updated.registrationCode,
      vehiclePlate: updated.vehiclePlate,
      assignedSlotId: updated.assignedSlotId,
      receivingStartTime: updated.receivingStartTime?.toISOString() ?? null,
    },
    metadata: { source: 'deliveries.start-receiving' },
  });
  emitQueueUpdated(scope);
  emitTrackUpdatesForScope(scope).catch(console.error);

  const slotName = updated.assignedSlot?.name ?? 'dock';
  sendPushToDelivery(delivery.registrationCode, {
    status: newStatus, occurredAt: updated.receivingStartTime?.toISOString(),
    title: 'Bắt đầu giao hàng',
    body: `Xe ${delivery.vehiclePlate} tại ${slotName}`,
    tag: 'delivery-receiving-started',
    url: `/track/${delivery.registrationCode}`,
  }).catch(console.error);

  return updated;
}

export async function complete(id: string, user: AuthUser | undefined) {
  const preDelivery = await deliveryRepository.findDeliveryForLifecycleScope(id);
  if (preDelivery) {
    await ensureDeliveryAccess(user, preDelivery, 'receiving');
  }

  const result = await completeDelivery(id, userActor(user), { requireReceiving: user?.role === 'RECEIVING' });
  if (!result.delivery) throw domainError.notFound('Not found');
  if (result.outcome === 'invalid_status') {
    if (user?.role === 'RECEIVING') throw domainError.forbidden('Chỉ được hoàn tất khi xe đang nhận hàng.');
    throw domainError.conflict('Cannot complete delivery in current status', 'Cannot complete delivery in current status', { delivery: result.delivery });
  }

  const scope = await getScopeForDelivery(result.delivery);
  if (result.changed) {
    await recordAuditLog({
      ...userActor(user),
      action: 'delivery.complete',
      targetType: 'DeliveryRegistration',
      targetId: result.delivery.id,
      businessLocationId: scope.businessLocationId,
      unitConfigId: result.delivery.unitConfigId ?? scope.unitConfigId,
      after: {
        status: result.delivery.status,
        registrationCode: result.delivery.registrationCode,
        vehiclePlate: result.delivery.vehiclePlate,
        completedTime: result.delivery.completedTime?.toISOString() ?? null,
      },
      metadata: {
        releasedSlotId: result.releasedSlotId,
        source: 'deliveries.complete',
      },
    });
    emitDeliveryCompleted(id, scope);
    emitQueueUpdated(scope);
    emitSlotUpdated(scope);
    emitTrackUpdated(result.delivery.registrationCode).catch(console.error);
    emitTrackUpdatesForScope(scope).catch(console.error);
    await archiveDelivery({
      deliveryId: result.delivery.id,
      finalStatus: DeliveryHistoryFinalStatus.COMPLETED,
      archiveReason: 'COMPLETED',
      ...userActor(user),
      closeReason: 'Hoàn tất nhận hàng',
      deleteOperationalRow: false,
    });

    sendPushToDelivery(result.delivery.registrationCode, {
      status: 'COMPLETED', occurredAt: result.delivery.completedTime?.toISOString(),
      title: 'Giao hàng hoàn thành',
      body: `Xe ${result.delivery.vehiclePlate} — Cảm ơn bạn đã giao hàng!`,
      tag: 'delivery-completed',
      url: `/track/${result.delivery.registrationCode}`,
    }).catch(console.error);
    triggerAutoAssignForReleasedSlot(result.releasedSlotId, result.delivery.receivingUnit, scope).catch(console.error);
  }

  return { success: true, delivery: result.delivery, idempotent: !result.changed };
}

export async function cancel(id: string, reason: string, user: AuthUser | undefined) {
  const preDelivery = await deliveryRepository.findDeliveryForLifecycleScope(id);
  if (preDelivery) {
    await ensureDeliveryAccess(user, preDelivery, 'receiving');
  }

  const result = await cancelDelivery(id, reason, userActor(user), { calledOnly: user?.role === 'RECEIVING' });
  if (!result.delivery) throw domainError.notFound('Not found');
  if (result.outcome === 'invalid_status') {
    if (user?.role === 'RECEIVING') throw domainError.forbidden('Chỉ được hủy khi xe đang được gọi.');
    throw domainError.conflict('Cannot cancel delivery in current status', 'Cannot cancel delivery in current status', { delivery: result.delivery });
  }

  const scope = await getScopeForDelivery(result.delivery);
  if (result.changed) {
    await recordAuditLog({
      ...userActor(user),
      action: 'delivery.cancel',
      targetType: 'DeliveryRegistration',
      targetId: result.delivery.id,
      businessLocationId: scope.businessLocationId,
      unitConfigId: result.delivery.unitConfigId ?? scope.unitConfigId,
      after: {
        status: result.delivery.status,
        registrationCode: result.delivery.registrationCode,
        vehiclePlate: result.delivery.vehiclePlate,
        cancelReason: result.delivery.cancelReason,
      },
      metadata: {
        releasedSlotId: result.releasedSlotId,
        reason,
        source: 'deliveries.cancel',
      },
    });
    emitQueueUpdated(scope);
    emitSlotUpdated(scope);
    emitTrackUpdated(result.delivery.registrationCode).catch(console.error);
    emitTrackUpdatesForScope(scope).catch(console.error);
    sendPushToDelivery(result.delivery.registrationCode, {
      status: 'CANCELLED', occurredAt: result.delivery.updatedAt.toISOString(),
      title: 'Lượt giao hàng đã hủy',
      body: `Xe ${result.delivery.vehiclePlate} — vui lòng liên hệ nhân viên nếu cần hỗ trợ.`,
      tag: 'delivery-cancelled',
      url: `/track/${result.delivery.registrationCode}`,
    }).catch(console.error);

    if (result.releasedSlotId) {
      triggerAutoAssignForReleasedSlot(result.releasedSlotId, result.delivery.receivingUnit, scope).catch(console.error);
    }
  }

  return { success: true, delivery: result.delivery, idempotent: !result.changed };
}
