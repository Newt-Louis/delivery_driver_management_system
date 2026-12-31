import { isDomainError } from '../modules/shared/domainError';
import { publicTraffic } from '../middleware/publicTraffic';
import { z } from 'zod';
import { MANUAL_REGISTRATION_ROLES } from '../domain/permissions';
import { Router, Response } from 'express';
import { asyncHandler } from '../lib/asyncHandler';
import { authenticate, enforceScope, requireRole, resolvePublicScope } from '../middleware/auth';
import { checkInFailureGuard, checkInVolumeLimiter, trackCheckInFailures } from '../middleware/checkInRateLimit';
import { publicWriteLimiter } from '../middleware/rateLimit';
import { DeliveryFormRequest } from '../modules/deliveries/deliveryFormRequest';
import { sendDomainError } from '../modules/http/domainErrorResponse';
import * as deliveryService from '../modules/deliveries/deliveryService';
import { verifyQuickRegistrationCode } from '../modules/deliveries/quickRegistrationService';

const router = Router();
const manualAccess = Router();
manualAccess.use(authenticate, requireRole(...MANUAL_REGISTRATION_ROLES), enforceScope);

async function respond(res: Response, action: Promise<unknown>, successStatus = 200) {
  try {
    res.status(successStatus).json(await action);
  } catch (error) {
    if (sendDomainError(res, error)) return;
    throw error;
  }
}

// POST /api/deliveries/auto-dispatch/:unit  — manually trigger auto-assign for a unit
router.post('/auto-dispatch/:unit', authenticate, enforceScope, requireRole('SUPERADMIN', 'ADMIN_LOC', 'ADMIN_OPE'), asyncHandler(async (req, res) => {
  const unit = DeliveryFormRequest.parseAutoDispatchUnit(req.params.unit);
  if (!unit) {
    res.status(400).json({ error: 'Đơn vị không hợp lệ' });
    return;
  }
  await respond(res, deliveryService.autoDispatch(unit, req.user, req.scope));
}));

// POST /api/deliveries/register
router.post('/register', publicTraffic('registration', 30), (req, res, next) => {
  if (req.body?.quickVerificationToken && req.body?.manualRegistration !== true) return next();
  manualAccess(req, res, next);
}, asyncHandler(async (req, res) => {
  const key = z.string().uuid().optional().parse(req.get('Idempotency-Key'));
  const body = DeliveryFormRequest.parseRegister(req.body);
  await respond(res, deliveryService.registerDelivery(body, {
    userAgent: req.get('user-agent'),
    clientHintMobile: req.get('sec-ch-ua-mobile'),
    clientMobile: body.clientDevice?.mobile,
  }, req.user, key), 201);
}));

// POST /api/deliveries/quick-verify
router.post('/quick-verify', publicTraffic('quick-verify', 20, 60_000, { limit: 10, perTrip: false }), asyncHandler(async (req, res) => {
  const body = DeliveryFormRequest.parseQuickVerify(req.body);
  try {
    res.json(await verifyQuickRegistrationCode(body.code, body.businessLocationId));
  } catch (error) {
    if (isDomainError(error) && (error.kind === 'not_found' || error.code === 'InvalidOrderCode')) {
      await res.locals.recordLookupFailure();
    }
    if (!sendDomainError(res, error)) throw error;
  }
}));

// POST /api/deliveries/manual-registration-code — reference code for one manual registration session
router.post('/manual-registration-code', publicWriteLimiter, manualAccess, asyncHandler(async (_req, res) => {
  await respond(res, Promise.resolve(deliveryService.createManualRegistrationCode()), 201);
}));

// GET /api/deliveries
router.get('/', authenticate, enforceScope, asyncHandler(async (req, res) => {
  const query = DeliveryFormRequest.parseListQuery(req.query as Record<string, unknown>);
  let scope = req.scope;
  if (req.user?.role === 'RECEIVING' && !scope?.unitConfigId) {
    const unitConfigIds = req.user.operationUnits
      .filter((unit) => unit.isActive && unit.businessLocationId === scope?.businessLocationId)
      .map((unit) => unit.id);
    if (!unitConfigIds.length) {
      res.json([]);
      return;
    }
    scope = { ...scope, unitConfigIds };
  }
  res.json(await deliveryService.listDeliveries({ ...query, scope }));
}));

// GET /api/deliveries/queue
router.get('/queue', resolvePublicScope, asyncHandler(async (req, res) => {
  res.json(await deliveryService.getQueue(req.scope));
}));

// PATCH /api/deliveries/check-in-lookup
router.patch('/check-in-lookup', authenticate, enforceScope, requireRole('SUPERADMIN', 'ADMIN_LOC', 'ADMIN_OPE', 'CHECKIN'), checkInVolumeLimiter, checkInFailureGuard, asyncHandler(async (req, res) => {
  await respond(res, trackCheckInFailures(req, async () => {
    const body = DeliveryFormRequest.parseCheckInLookup(req.body);
    return deliveryService.checkInLookup(body, req.user);
  }));
}));

router.get('/by-code/:code', authenticate, enforceScope, requireRole('SUPERADMIN', 'ADMIN_LOC', 'ADMIN_OPE', 'RECEIVING'), asyncHandler(async (req, res) => {
  await respond(res, deliveryService.lookupReceivingCode(req.params.code, req.user));
}));

// GET /api/deliveries/:id
router.get('/:id', authenticate, enforceScope, asyncHandler(async (req, res) => {
  await respond(res, deliveryService.getDeliveryDetails(req.params.id, req.user));
}));

// GET /api/deliveries/:id/borrowable-slots — slots offered by the "Mượn slot" popup
router.get('/:id/borrowable-slots', authenticate, enforceScope, requireRole('SUPERADMIN', 'ADMIN_LOC', 'ADMIN_OPE'), asyncHandler(async (req, res) => {
  await respond(res, deliveryService.getBorrowableSlots(req.params.id, req.user));
}));

// PATCH /api/deliveries/:id/call
router.patch('/:id/call', authenticate, enforceScope, requireRole('SUPERADMIN', 'ADMIN_LOC', 'ADMIN_OPE'), asyncHandler(async (req, res) => {
  const { slotId, waitingOnly } = DeliveryFormRequest.parseCall(req.body);
  await respond(res, deliveryService.callDelivery(req.params.id, slotId, req.user, waitingOnly));
}));

// PATCH /api/deliveries/:id/start-receiving
router.patch('/:id/start-receiving', authenticate, enforceScope, requireRole('SUPERADMIN', 'ADMIN_LOC', 'ADMIN_OPE', 'RECEIVING'), asyncHandler(async (req, res) => {
  await respond(res, deliveryService.startReceiving(req.params.id, req.user));
}));

// PATCH /api/deliveries/:id/complete
router.patch('/:id/complete', authenticate, enforceScope, requireRole('SUPERADMIN', 'ADMIN_LOC', 'ADMIN_OPE', 'RECEIVING'), asyncHandler(async (req, res) => {
  await respond(res, deliveryService.complete(req.params.id, req.user));
}));

// PATCH /api/deliveries/:id/cancel
router.patch('/:id/cancel', authenticate, enforceScope, requireRole('SUPERADMIN', 'ADMIN_LOC', 'ADMIN_OPE'), asyncHandler(async (req, res) => {
  const reason = DeliveryFormRequest.parseCancelReason(req.body);
  await respond(res, deliveryService.cancel(req.params.id, reason, req.user));
}));

export default router;
