import { MANUAL_REGISTRATION_ROLES } from '../domain/permissions';
import { Router, Request, Response } from 'express';
import { asyncHandler } from '../lib/asyncHandler';
import { authenticate } from '../middleware/auth';
import { authLoginLimiter } from '../middleware/rateLimit';
import { AuthFormRequest } from '../modules/auth/authFormRequest';
import { sendDomainError } from '../modules/http/domainErrorResponse';
import * as authService from '../modules/auth/authService';

const router = Router();

function authRequestContext(req: Request): authService.AuthRequestContext {
  return {
    headers: req.headers as Record<string, string | string[] | undefined>,
    socketRemoteAddress: req.socket.remoteAddress,
    ip: req.ip ?? '',
    hostname: req.hostname,
    protocol: req.protocol,
    host: req.get('host') ?? '',
    forwardedProto: req.headers['x-forwarded-proto'],
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  };
}

async function respond(res: Response, action: Promise<unknown>, successStatus = 200) {
  try {
    res.status(successStatus).json(await action);
  } catch (error) {
    if (sendDomainError(res, error)) return;
    throw error;
  }
}

router.post('/login', authLoginLimiter, asyncHandler(async (req, res) => {
  const body = AuthFormRequest.parseLogin(req.body);
  try {
    const result = await authService.login(body, authRequestContext(req));
    res.json(result);
  } catch (error) {
    if (sendDomainError(res, error)) return;
    throw error;
  }
}));

// Used by the web server before serving an internal page on a direct navigation.
const staffPageRoles = new Map<string, string[]>([
  ['dashboard', ['SUPERADMIN', 'ADMIN_LOC', 'ADMIN_OPE', 'RECEIVING']],
  ['register-manual', MANUAL_REGISTRATION_ROLES],
  ['check-in', ['SUPERADMIN', 'ADMIN_LOC', 'ADMIN_OPE', 'CHECKIN']],
  ['docks', ['SUPERADMIN', 'ADMIN_LOC', 'ADMIN_OPE']],
  ['receiving-times', ['SUPERADMIN', 'ADMIN_LOC', 'ADMIN_OPE']],
  ['reports', ['SUPERADMIN', 'ADMIN_LOC', 'ADMIN_OPE']],
  ['histories', ['SUPERADMIN', 'ADMIN_LOC', 'ADMIN_OPE']],
  ['backoffice', ['SUPERADMIN', 'ADMIN_LOC']],
  ['superadmin', ['SUPERADMIN']],
]);

router.get('/staff-page', authenticate, (req, res) => {
  const page = req.get('X-Staff-Page')?.toLowerCase() ?? '';
  res.set('Cache-Control', 'no-store');
  if (!staffPageRoles.get(page)?.includes(req.user!.role)) {
    res.status(403).json({ error: 'Forbidden', message: 'Bạn không có quyền truy cập trang này.' });
    return;
  }
  res.sendStatus(204);
});

router.get('/me', authenticate, asyncHandler(async (req, res) => {
  await respond(res, authService.currentUser(req.user!, req.authSession));
}));

router.get('/operational-context/locations', authenticate, asyncHandler(async (req, res) => {
  await respond(res, authService.listOperationalBusinessLocations(req.user!));
}));

router.post('/operational-context', authenticate, asyncHandler(async (req, res) => {
  const body = AuthFormRequest.parseOperationalContext(req.body);
  await respond(res, authService.selectOperationalContext(req.user!, req.authSession, body));
}));

router.post('/renew', authLoginLimiter, asyncHandler(async (req, res) => {
  const token = AuthFormRequest.parseBearerToken(req.headers.authorization);
  if (!token) {
    res.status(401).json({ error: 'Unauthorized', message: 'Bạn cần đăng nhập để tiếp tục.' });
    return;
  }

  await respond(res, authService.renew(token));
}));

router.post('/logout', authenticate, asyncHandler(async (req, res) => {
  await respond(res, authService.logout(req.authSession));
}));

/* TODO(FaceID): Re-enable registration and authentication with per-account settings.
router.post('/face-id/register/options', authenticate, asyncHandler(async (req, res) => {
  await respond(res, authService.faceRegistrationOptions(req.user!, authRequestContext(req)));
}));

router.post('/face-id/register/verify', authenticate, asyncHandler(async (req, res) => {
  const body = AuthFormRequest.parseFaceRegisterVerify(req.body);
  await respond(res, authService.verifyFaceRegistrationForUser(req.user!, body), 201);
}));

router.post('/face-id/authenticate/options', authLoginLimiter, asyncHandler(async (req, res) => {
  const body = AuthFormRequest.parseFaceOptions(req.body);
  await respond(res, authService.faceAuthenticationOptions(body, authRequestContext(req)));
}));

router.post('/face-id/authenticate/verify', authLoginLimiter, asyncHandler(async (req, res) => {
  const body = AuthFormRequest.parseFaceAuthVerify(req.body);
  await respond(res, authService.verifyFaceAuthenticationForLogin(body, authRequestContext(req)));
}));

*/

export default router;
