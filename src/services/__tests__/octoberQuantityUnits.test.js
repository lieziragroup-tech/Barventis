import { describe, expect, it } from 'vitest';
import {
  calculateIngredientCostResult,
  convertQtyToStockUnit,
  getUnitPrice,
  parsePackSize,
} from '../costUtils.js';
import {
  calculateClosingStockQty,
  calculateInferredFullFromBroken,
  convertQtyToStockUnit as convertOut,
  getBrokenUnitLabel,
} from '../dailyInventoryMath.js';

const scope = { id: 42, tenant_id: 'tenant-fixture', branch_id: 'branch-fixture' };

function conversionsFor({ from, to, factor, ...overrides }) {
  return new Map([[scope.id, [{
    material_id: scope.id,
    tenant_id: scope.tenant_id,
    branch_id: scope.branch_id,
    from_unit: from,
    to_unit: to,
    factor,
    ...overrides,
  }]]]);
}

describe('October stock and cost quantity modes', () => {
  it('calculates the same bottle quantity and HPP from liters and milliliters', () => {
    const material = { ...scope, unit: 'btl', full_pack: 'botol = 1 L', price: 220000 };
    const conversions = conversionsFor({ from: 'l', to: 'btl', factor: 1 });
    for (const [quantity, unit] of [[1, 'L'], [1000, 'ml']]) {
      expect(convertQtyToStockUnit(material, quantity, unit, conversions)).toEqual({ qty: 1, resolved: true });
      expect(convertOut(material, quantity, unit, conversions)).toBe(1);
      expect(calculateIngredientCostResult(material, quantity, unit, conversions)).toEqual({ amount: 220000, resolved: true });
    }
    expect(calculateClosingStockQty(material, 2, 250, conversions)).toBeCloseTo(2.25);
    expect(calculateInferredFullFromBroken(material, 2.25, 250, { unitConversionMap: conversions })).toMatchObject({
      fullQty: 2, valid: true,
    });
  });

  it('preserves the BROKEN unit consistently when reloading legacy free-text material', () => {
    const material = { unit: 'btl', full_pack: '1 L', price: 220000 };
    expect(getBrokenUnitLabel(material)).toBe('l');
    expect(calculateClosingStockQty(material, 2, 0.25)).toBeCloseTo(2.25);
    expect(calculateInferredFullFromBroken(material, 2.25, 0.25)).toMatchObject({
      fullQty: 2, valid: true,
    });
    expect(calculateInferredFullFromBroken(material, 2.25, 250, { brokenUnit: 'ml' })).toMatchObject({
      fullQty: 2, valid: true,
    });
  });

  it('keeps a legacy price pack separate from a stock kilogram', () => {
    const material = { ...scope, unit: 'kg', full_pack: 'kg = 200 gr', price: 15000 };
    const conversions = conversionsFor({ from: 'gr', to: 'kg', factor: 200 });
    expect(convertQtyToStockUnit(material, 1000, 'gr', conversions)).toEqual({ qty: 1, resolved: true });
    expect(calculateClosingStockQty(material, 2, 50, conversions)).toBeCloseTo(0.45);
    expect(calculateIngredientCostResult(material, 1, 'kg', conversions)).toEqual({ amount: 75000, resolved: true });
  });

  it('scales every kilogram by 1000 and preserves small fractions of a stock pack', () => {
    expect(parsePackSize('pck = 60 kg')).toBe(60000);
    const material = { unit: 'pack', full_pack: 'pck = 1000 grams', price: 120000 };
    expect(convertQtyToStockUnit(material, 1, 'g').qty).toBeCloseTo(0.001, 10);
    expect(calculateIngredientCostResult(material, 1, 'kg')).toEqual({ amount: 120000, resolved: true });
  });

  it.each([
    ['gr', 0.25, 'kg', 250, 5000],
    ['ml', 0.25, 'L', 250, 5000],
    ['pcs', 2, 'piece', 2, 40],
  ])('keeps %s stock and price per base unit in direct mode', (unit, inputQty, inputUnit, stockQty, amount) => {
    const material = { unit, price: 20 };
    expect(convertQtyToStockUnit(material, inputQty, inputUnit)).toEqual({ qty: stockQty, resolved: true });
    expect(calculateIngredientCostResult(material, inputQty, inputUnit)).toEqual({ amount, resolved: true });
    expect(calculateClosingStockQty(material, stockQty, 0)).toBe(stockQty);
  });

  it('uses the recorded stock price basis without treating packaging as the price denominator', () => {
    const material = { unit: 'ml', full_pack: 'btl = 1 L', price: 45, unit_price_basis: 'stock_unit' };
    expect(calculateIngredientCostResult(material, 1, 'btl')).toEqual({ amount: 45000, resolved: true });
  });

  it('rejects cross-dimension conversion without an explicit factor for the same tenant, branch and material', () => {
    const material = { ...scope, unit: 'gr', full_pack: '1000 ml', price: 10000 };
    for (const conversions of [
      undefined,
      new Map([[scope.id, 1000]]),
      conversionsFor({ from: 'gr', to: 'ml', factor: 2, branch_id: 'another-branch' }),
      conversionsFor({ from: 'gr', to: 'ml', factor: 2, tenant_id: 'another-tenant' }),
      conversionsFor({ from: 'gr', to: 'ml', factor: 2, material_id: 41 }),
    ]) {
      expect(convertQtyToStockUnit(material, 10, 'ml', conversions)).toMatchObject({ qty: null, resolved: false });
      expect(calculateIngredientCostResult(material, 20, 'gr', conversions)).toMatchObject({ amount: 0, resolved: false });
      expect(() => calculateClosingStockQty(material, 0, 10, conversions)).toThrow(/FULL\/BROKEN/);
    }
  });

  it('honors an explicit material factor for HPP, OUT and BROKEN in either direction', () => {
    const material = { ...scope, unit: 'gr', full_pack: '1000 ml', price: 10000 };
    const conversions = conversionsFor({ from: 'gr', to: 'ml', factor: 2 });
    expect(convertQtyToStockUnit(material, 10, 'ml', conversions)).toEqual({ qty: 20, resolved: true });
    expect(convertOut(material, 10, 'ml', conversions)).toBe(20);
    expect(calculateClosingStockQty(material, 1, 10, conversions)).toBe(2020);
    expect(calculateIngredientCostResult(material, 20, 'gr', conversions)).toEqual({ amount: 100, resolved: true });
  });

  it.each(['pck', 'gr'])('rejects a conflicting stored factor without losing the native %s unit', (unit) => {
    const material = { ...scope, unit, full_pack: 'pck = 1000 gr', price: 40000 };
    const conversions = conversionsFor({ from: 'gr', to: 'pck', factor: 500 });
    if (unit === 'pck') {
      expect(convertQtyToStockUnit(material, 100, 'gr', conversions)).toMatchObject({ qty: null, resolved: false });
      expect(() => calculateClosingStockQty(material, 2, 100, conversions)).toThrow(/FULL\/BROKEN/);
    } else {
      expect(convertQtyToStockUnit(material, 1, 'pck', conversions)).toMatchObject({ qty: null, resolved: false });
    }
    expect(convertQtyToStockUnit(material, 5, unit, conversions)).toEqual({ qty: 5, resolved: true });
    expect(getUnitPrice(material, conversions)).toMatchObject({ resolved: false, reason: expect.stringMatching(/tidak konsisten/) });
  });

  it('does not infer a conversion between distinct labels without a shared unit family', () => {
    const material = { unit: 'satuan lama', full_pack: 'satuan lama = 2 carton', price: 2300 };
    expect(convertQtyToStockUnit(material, 1, 'carton')).toMatchObject({ qty: null, resolved: false });
  });

  it('does not treat a bare milliliter claim on a pcs item as a packaging definition', () => {
    const material = { unit: 'pcs', full_pack: '1000 ml', price: 2300 };
    expect(convertQtyToStockUnit(material, 100, 'ml')).toMatchObject({ qty: null, resolved: false });
    expect(convertQtyToStockUnit(material, 1, 'pcs')).toEqual({ qty: 1, resolved: true });
  });
});
