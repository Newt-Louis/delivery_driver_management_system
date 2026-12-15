import test from 'node:test';
import assert from 'node:assert/strict';
import { GoodsType } from '@prisma/client';
import { resolveCheckInGoodsType } from '../services/priorityVendorPolicy';

test('check-in classifies a matching vendor regardless of original goods', () => {
  assert.deepEqual(resolveCheckInGoodsType({ goodsType: GoodsType.FRESH_FOOD, originalGoodsType: GoodsType.FRESH_FOOD, vendorMatches: true }),
    { goodsType: GoodsType.PRIORITY_VENDOR, priorityVendor: true });
});

test('check-in restores the original goods when the vendor is no longer active', () => {
  assert.deepEqual(resolveCheckInGoodsType({ goodsType: GoodsType.PRIORITY_VENDOR, originalGoodsType: GoodsType.THI_CONG, vendorMatches: false }),
    { goodsType: GoodsType.THI_CONG, priorityVendor: false });
});

test('legacy priority delivery without its original goods cannot be silently reclassified', () => {
  assert.throws(() => resolveCheckInGoodsType({ goodsType: GoodsType.PRIORITY_VENDOR, originalGoodsType: null, vendorMatches: false }),
    { code: 'OriginalGoodsTypeUnknown' });
  assert.deepEqual(resolveCheckInGoodsType({ goodsType: GoodsType.PRIORITY_VENDOR, originalGoodsType: null, vendorMatches: true }),
    { goodsType: GoodsType.PRIORITY_VENDOR, priorityVendor: true });
});

test('ordinary legacy goods remain unchanged without an eligible vendor', () => {
  assert.deepEqual(resolveCheckInGoodsType({ goodsType: GoodsType.GENERAL_GOODS, originalGoodsType: null, vendorMatches: false }),
    { goodsType: GoodsType.GENERAL_GOODS, priorityVendor: false });
});

test('an unconfigured slot only calls ordinary goods until priority vendors are explicitly enabled', async () => {
  const { candidateGoodsForSlot } = await import('../services/borrowPriority');
  assert.equal(candidateGoodsForSlot({ acceptedGoods: [], goodsPriority: [] }).includes(GoodsType.PRIORITY_VENDOR), false);
  assert.deepEqual(candidateGoodsForSlot({ acceptedGoods: [GoodsType.PRIORITY_VENDOR], goodsPriority: [] }), [GoodsType.PRIORITY_VENDOR]);
});
