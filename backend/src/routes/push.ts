import { trackAccessSeconds } from '../services/trackAccess';
import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { asyncHandler } from '../lib/asyncHandler';
import { vapidPublicKey } from '../services/webPush';
import { publicWriteLimiter } from '../middleware/rateLimit';

const router = Router();

// GET /api/push/vapid-public-key — frontend needs this to subscribe
router.get('/vapid-public-key', (_req, res) => {
  if (!vapidPublicKey) {
    res.status(503).json({ error: 'PushNotConfigured', message: 'Thông báo đẩy chưa được cấu hình trên hệ thống.' });
    return;
  }
  res.json({ publicKey: vapidPublicKey });
});

// POST /api/push/subscribe — register or refresh a push subscription
router.post('/subscribe', publicWriteLimiter, asyncHandler(async (req: Request, res: Response) => {
  const { subscription, deliveryCode } = req.body as {
    subscription?: { endpoint: string; keys: { p256dh: string; auth: string } };
    deliveryCode?: string;
  };

  if (typeof subscription?.endpoint !== 'string' || !subscription.endpoint.startsWith('https://')
    || typeof subscription.keys?.p256dh !== 'string' || !subscription.keys.p256dh
    || typeof subscription.keys?.auth !== 'string' || !subscription.keys.auth) {
    res.status(400).json({ error: 'InvalidSubscription', message: 'Thông tin đăng ký nhận thông báo không hợp lệ.' });
    return;
  }
  if (typeof deliveryCode !== 'string' || !deliveryCode.trim()) {
    res.status(400).json({ error: 'MissingDeliveryCode', message: 'Thiếu mã đăng ký giao hàng.' });
    return;
  }

  const code = deliveryCode.trim().toUpperCase();
  if (!await trackAccessSeconds(code, req.get('X-Track-Access'))) {
    res.status(403).json({ message: 'Vui lòng xác minh số điện thoại trước khi nhận thông báo.' });
    return;
  }
  const delivery = await prisma.deliveryRegistration.findUnique({ where: { registrationCode: code }, select: { status: true } });
  if (!delivery || ['COMPLETED', 'CANCELLED', 'EXPIRED', 'INCOMPLETED'].includes(delivery.status)) {
    res.status(409).json({ error: 'DeliveryClosed', message: 'Chuyến này không còn nhận thông báo.' });
    return;
  }

  const result = await prisma.pushSubscription.upsert({
    where: { endpoint: subscription.endpoint },
    create: {
      endpoint:     subscription.endpoint,
      trackVerified: true,
      p256dh:       subscription.keys.p256dh,
      auth:         subscription.keys.auth,
      deliveryCode: deliveryCode.trim().toUpperCase(),
    },
    update: {
      trackVerified: true,
      p256dh:       subscription.keys.p256dh,
      auth:         subscription.keys.auth,
      deliveryCode: deliveryCode.trim().toUpperCase(),
    },
  });

  // A terminal transition may race with the upsert above.
  const latest = await prisma.deliveryRegistration.findUnique({ where: { registrationCode: code }, select: { status: true } });
  if (!latest || ['COMPLETED', 'CANCELLED', 'EXPIRED', 'INCOMPLETED'].includes(latest.status)) {
    await prisma.pushSubscription.deleteMany({ where: { endpoint: subscription.endpoint, deliveryCode: code } });
    res.status(409).json({ error: 'DeliveryClosed', message: 'Chuyến này đã kết thúc.' });
    return;
  }

  console.log('[Push] Subscription saved:', {
    deliveryCode: result.deliveryCode,
    endpoint: result.endpoint.substring(0, 50) + '...',
  });

  res.json({ ok: true, message: 'Đã bật nhận thông báo.' });
}));

// DELETE /api/push/unsubscribe
router.delete('/unsubscribe', asyncHandler(async (req: Request, res: Response) => {
  const { endpoint, deliveryCode } = req.body as { endpoint?: string; deliveryCode?: string };
  if (typeof endpoint !== 'string' || !endpoint || (deliveryCode !== undefined && typeof deliveryCode !== 'string')) {
    res.status(400).json({ error: 'InvalidUnsubscribe', message: 'Thông tin hủy nhận thông báo không hợp lệ.' }); return;
  }
  await prisma.pushSubscription.deleteMany({ where: { endpoint, ...(deliveryCode ? { deliveryCode: deliveryCode.trim().toUpperCase() } : {}) } });
  res.json({ ok: true });
}));

export default router;
