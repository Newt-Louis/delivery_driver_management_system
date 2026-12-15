import type { Prisma } from '@prisma/client';
import { GoodsType } from '@prisma/client';
import { domainError } from '../modules/shared/domainError';

export function resolveCheckInGoodsType(args: {
  goodsType: GoodsType;
  originalGoodsType: GoodsType | null;
  vendorMatches: boolean;
}): { goodsType: GoodsType; priorityVendor: boolean } {
  if (args.vendorMatches) return { goodsType: GoodsType.PRIORITY_VENDOR, priorityVendor: true };
  const original = args.originalGoodsType ?? args.goodsType;
  if (original === GoodsType.PRIORITY_VENDOR) {
    throw domainError.conflict('Không thể xác định loại hàng gốc của lượt NCC Ưu tiên cũ. Vui lòng kiểm tra mã nhà cung cấp hoặc đăng ký lại.', 'OriginalGoodsTypeUnknown');
  }
  return { goodsType: original, priorityVendor: false };
}

export async function resolveUnitGoodsTypeId(
  tx: Prisma.TransactionClient, unitConfigId: string, baseType: GoodsType, preferredId?: string | null,
): Promise<string | null> {
  const where = { unitConfigId, baseType };
  if (preferredId) {
    const selected = await tx.unitGoodsType.findFirst({ where: { ...where, id: preferredId }, select: { id: true } });
    if (selected) return selected.id;
  }
  const standard = await tx.unitGoodsType.findFirst({
    where, select: { id: true }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
  });
  return standard?.id ?? null;
}
