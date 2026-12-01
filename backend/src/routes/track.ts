import { Router, Request, Response } from 'express';
import { DeliveryStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { asyncHandler } from '../lib/asyncHandler';
import { getTrackDelivery } from '../services/trackRealtime';
import { publicLookupLimiter } from '../middleware/rateLimit';
import { normalizeVehiclePlate } from '../modules/deliveries/deliveryRepository';
import { findSupersededRegistration } from '../modules/registrationHistory/registrationHistoryRepository';

// ─── Ticket code format: UNIT-VTYPE + 3-digit sequence ───────────────────────
const VT_TICKET_PREFIX: Record<string, string> = {
  TRUCK: 'T', MOTORBIKE: 'M',
};
function normalizeTicketPrefix(value: string): string {
  const normalized = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase();
  return normalized || 'UNIT';
}
export function formatTicketCode(unit: string, vehicleType: string, n: number): string {
  const up = normalizeTicketPrefix(unit);
  const vp = VT_TICKET_PREFIX[vehicleType] ?? 'X';
  return `${up}-${vp}${String(n).padStart(3, '0')}`;
}

const router = Router();

// GET /api/track/search?plate= — look up registration code by vehicle plate (read-only)
router.get('/search', publicLookupLimiter, asyncHandler(async (req: Request, res: Response) => {
  const plate = typeof req.query.plate === 'string' ? normalizeVehiclePlate(req.query.plate) : '';
  const businessLocationId = typeof req.query.businessLocationId === 'string' ? req.query.businessLocationId : undefined;
  if (!plate) {
    res.status(400).json({ error: 'Vui lòng nhập biển số xe' });
    return;
  }

  // Find most recent non-expired/cancelled delivery for this plate
  const deliveries = await prisma.deliveryRegistration.findMany({
    where: {
      vehiclePlate: plate,
      ...(businessLocationId ? { unitConfig: { businessLocationId } } : {}),
      status: { notIn: ['CANCELLED', 'EXPIRED'] },
    },
    orderBy: { createdAt: 'desc' },
    select: { registrationCode: true, unitConfig: { select: { businessLocationId: true } } },
  });
  if (!businessLocationId && new Set(deliveries.map((delivery) => delivery.unitConfig?.businessLocationId)).size > 1) {
    res.status(409).json({ error: 'Biển số có lượt đăng ký tại nhiều địa điểm. Vui lòng chọn địa điểm trước khi tra cứu.' });
    return;
  }
  const delivery = deliveries[0];

  if (!delivery) {
    res.status(404).json({ error: `Không tìm thấy lượt đăng ký nào cho biển số ${plate}` });
    return;
  }

  res.json({ registrationCode: delivery.registrationCode });
}));

// GET /api/track/:code — public, no sensitive fields
// When status=WAITING, also returns queueInfo { position, totalWaiting, estimatedWaitMinutes, availableSlots }
router.get('/:code', asyncHandler(async (req: Request, res: Response) => {
  const delivery = await getTrackDelivery(req.params.code);
  if (!delivery) {
    // Trang public: chỉ báo mã đã bị thay thế, không tiết lộ mã mới.
    const superseded = await findSupersededRegistration(req.params.code.trim().toUpperCase());
    if (superseded) {
      res.status(404).json({
        error: 'Mã đăng ký này đã được thay thế bởi lần đăng ký mới hơn. Vui lòng dùng mã QR của lần đăng ký mới nhất.',
        code: 'RegistrationSuperseded',
        supersededAt: superseded.supersededAt.toISOString(),
      });
      return;
    }
    res.status(404).json({ error: 'Không tìm thấy đăng ký' });
    return;
  }
  res.json(delivery);
}));

// POST /api/track/active-session
// Accepts an array of codes, returns the single most relevant active code (if any).
// Priority: WAITING/CALLED > REGISTERED > Others (not COMPLETED/CANCELLED/EXPIRED).
router.post('/active-session', asyncHandler(async (req: Request, res: Response) => {
  const { codes } = req.body as { codes?: string[] };
  if (!Array.isArray(codes) || codes.length === 0) {
    res.json({ activeCode: null });
    return;
  }
  const cleanCodes = codes.map(c => typeof c === 'string' ? c.trim().toUpperCase() : '').filter(Boolean);
  if (cleanCodes.length === 0) {
    res.json({ activeCode: null });
    return;
  }

  const deliveries = await prisma.deliveryRegistration.findMany({
    where: {
      registrationCode: { in: cleanCodes },
      status: { notIn: ['COMPLETED', 'CANCELLED', 'EXPIRED'] },
    },
    select: { registrationCode: true, status: true, requestedTime: true },
  });

  if (deliveries.length === 0) {
    res.json({ activeCode: null });
    return;
  }

  // Find priority
  let best = deliveries[0];
  const priority = (d: typeof deliveries[0]) => {
    if (d.status === 'CALLED') return 4;
    if (d.status === 'WAITING') return 3;
    if (d.status === 'RECEIVING' || d.status === 'AUTO_WAREHOUSE_RECEIVING') return 2;
    if (d.status === 'REGISTERED') return 1;
    return 0;
  };

  for (let i = 1; i < deliveries.length; i++) {
    const d = deliveries[i];
    const pD = priority(d);
    const pBest = priority(best);
    if (pD > pBest) {
      best = d;
    } else if (pD === pBest) {
      // If both are REGISTERED, prefer the one with requestedTime closest to now
      if (pD === 1 && d.requestedTime && best.requestedTime) {
        if (d.requestedTime < best.requestedTime) {
          best = d;
        }
      }
    }
  }

  res.json({ activeCode: best.registrationCode });
}));

export default router;
