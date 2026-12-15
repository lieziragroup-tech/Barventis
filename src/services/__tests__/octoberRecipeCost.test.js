import { describe, expect, it } from 'vitest';
import { getRecipeCost } from '../costUtils';
import { roundPostedStockQty } from '../dailyInventoryMath';
import { changeOutInputUnit, getInventoryRowMetrics } from '../../pages/shared/DailyInventory';

describe('October recipe cost and EOD unit parity', () => {
  const pack = { name: 'Bahan QA', unit: 'pck', full_pack: 'pck = 1000 gr', new_price: 176000 };

  it('computes the same Espresso HPP from grams or pack fractions', () => {
    const costs = [{ qty_in_use: 25, unit: 'gr' }, { qty_in_use: 0.025, unit: 'pck' }]
      .map(ingredient => getRecipeCost([ingredient], () => pack, new Map(), 0.05));
    expect(costs).toEqual([
      expect.objectContaining({ resolved: true, subtotal: 4400, fixCost: 220, basicCost: 4620 }),
      expect.objectContaining({ resolved: true, subtotal: 4400, fixCost: 220, basicCost: 4620 }),
    ]);
  });

  it('computes the Kasuna QA direct-count price and flags a recipe using an incompatible unit', () => {
    const material = { unit: 'pcs', full_pack: 'pcs = 1 pcs', price: 2300 };
    expect(getRecipeCost([{ qty_in_use: 1, unit: 'pcs' }], () => material, new Map(), 0.05))
      .toMatchObject({ resolved: true, subtotal: 2300, fixCost: 115, basicCost: 2415 });
    expect(getRecipeCost([{ qty_in_use: 1, unit: 'gr' }], () => material, new Map(), 0.05))
      .toMatchObject({ resolved: false, reason: expect.stringMatching(/Konversi satuan/) });
  });

  it('preserves input meaning while switching OUT from grams to pack and back', () => {
    const initial = { qty_out: '250', out_unit: 'gr', stok_awal: 2 };
    const packRow = changeOutInputUnit(pack, initial, 'pck');
    expect(packRow).toMatchObject({ qty_out: '0.25', out_unit: 'pck' });
    expect(changeOutInputUnit(pack, packRow, 'gr')).toEqual(initial);
    expect(getInventoryRowMetrics(pack, packRow)).toMatchObject({ outStockQty: 0.25, closing: 1.75 });
  });

  it('rounds 250 ml in a 750 ml bottle at the ledger boundary and refuses precision loss to zero', () => {
    const bottle = { name: 'Botol QA', unit: 'btl', full_pack: 'btl = 750 ml' };
    expect(getInventoryRowMetrics(bottle, { qty_out: 250, out_unit: 'ml', stok_awal: 1 })).toMatchObject({
      outStockQty: 0.3333,
      closing: 0.6667,
    });
    expect(roundPostedStockQty(0.001)).toBe(0.001);
    expect(() => roundPostedStockQty(0.000001)).toThrow(/terlalu kecil/);
  });
});
