import { GoodsType, type DeliveryRegistration, type Prisma, type Slot } from '@prisma/client';
import { ACTIVE_SLOT_DELIVERY_STATUSES, MANUAL_SLOT_STATUSES } from './slotState';

const DEFAULT_GOODS_PRIORITY: GoodsType[] = [
  GoodsType.FRESH_FOOD,
  GoodsType.GENERAL_GOODS,
  GoodsType.THI_CONG,
  GoodsType.AUTO_WAREHOUSE,
];

export function candidateGoodsForSlot(slot: Pick<Slot, 'acceptedGoods' | 'goodsPriority'>): GoodsType[] {
  const acceptedGoods = slot.acceptedGoods;
  const priority = slot.goodsPriority;

  const allowedGoods = acceptedGoods.length > 0
    ? acceptedGoods
    : DEFAULT_GOODS_PRIORITY;

  if (allowedGoods.length === 0) return [];

  const ordered = [
    ...priority.filter((goodsType) => allowedGoods.includes(goodsType)),
    ...allowedGoods.filter((goodsType) => !priority.includes(goodsType)),
  ];

  return [...new Set(ordered)];
}

export const BORROW_TURN_MESSAGE = 'Xe chưa đến lượt mượn slot. Vui lòng kiểm tra lại hàng chờ.';

type WaitingRow = Pick<DeliveryRegistration, 'id' | 'goodsType' | 'vehicleType'>;
type PrioritySlot = Pick<Slot, 'vehicleType' | 'acceptedGoods' | 'goodsPriority' | 'autoAssign' | 'id'>;

// One unit, operational home slots, and its WAITING rows already in dispatch FIFO order.
export function borrowTurnIds(queue: WaitingRow[], slots: PrioritySlot[], freeSlotIds: Set<string>) {
  const eligible = new Set<string>();
  for (const vehicleType of new Set(queue.map(row => row.vehicleType))) {
    const firstByGoods = new Map<GoodsType, string>();
    for (const row of queue) {
      if (row.vehicleType === vehicleType && !firstByGoods.has(row.goodsType)) firstByGoods.set(row.goodsType, row.id);
    }
    const configured = new Set<GoodsType>();
    const autoPicks = new Set<string>();
    for (const slot of slots) {
      if (slot.vehicleType !== vehicleType) continue;
      const priority = candidateGoodsForSlot(slot);
      for (const goods of priority) configured.add(goods);
      const first = priority.find(goods => firstByGoods.has(goods));
      if (!first) continue;
      const id = firstByGoods.get(first)!;
      eligible.add(id);
      if (slot.autoAssign && freeSlotIds.has(slot.id)) autoPicks.add(id);
    }
    for (const id of autoPicks) eligible.delete(id);
    for (const [goods, id] of firstByGoods) {
      if (!configured.has(goods)) eligible.add(id);
    }
  }
  return eligible;
}

export async function isBorrowTurn(db: Prisma.TransactionClient, delivery: Pick<DeliveryRegistration, 'id' | 'unitConfigId' | 'receivingUnit' | 'vehicleType'>) {
  const { unitConfigId, receivingUnit, vehicleType } = delivery;
  if (!unitConfigId) return false;
  const [queue, slots] = await Promise.all([
    db.deliveryRegistration.findMany({
      where: { unitConfigId, receivingUnit, vehicleType, status: 'WAITING' },
      select: { id: true, goodsType: true, vehicleType: true },
      orderBy: [{ checkinTime: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    }),
    db.slot.findMany({
      where: { zone: { unitConfigId }, assignedUnit: receivingUnit, vehicleType, isActive: true, status: { notIn: MANUAL_SLOT_STATUSES } },
      select: {
        id: true, vehicleType: true, acceptedGoods: true, goodsPriority: true, autoAssign: true, maxCapacity: true,
        _count: { select: { deliveries: { where: { status: { in: ACTIVE_SLOT_DELIVERY_STATUSES } } } } },
      },
    }),
  ]);
  const free = slots.filter(slot => slot._count.deliveries < slot.maxCapacity);
  return borrowTurnIds(queue, slots, new Set(free.map(slot => slot.id))).has(delivery.id);
}
