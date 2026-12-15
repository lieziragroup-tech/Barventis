import { describe, expect, it } from 'vitest';
import { buildESBProjections, esbDatasetHash, esbMenuKey } from '../modules/esbImport';
import { resolveInternalRole } from '../modules/internalRoles';
import { resolveDashboardRole, canUploadEsbSales, canWriteVarianceNotes } from '../modules/roleBoundaryUtils';

const beans = { id: 10, name: 'Coffee Bean', unit: 'pck', full_pack: 'pck = 1000 gr', price: 220000 };
const water = { id: 11, name: 'Air Mineral', unit: 'pcs', full_pack: 'pcs = 1 pcs', price: 2300 };
const recipes = [
  { id: 100, menu_name: 'Espresso', pos_code: 'SRC', recipe_ingredients: [
    { material_id: beans.id, qty_in_use: 20, unit: 'gr', materials: beans }
  ] },
  { id: 101, menu_name: 'Air Mineral', recipe_ingredients: [
    { material_id: water.id, qty_in_use: 1, unit: 'pcs', materials: water }
  ] }
];
const item = { salesDate: '2026-10-01', menu_name: 'Air Mineral', menu_code: 'SRC', category: 'Drink', qty: 1, total: 12000 };

describe('ESB import contracts', () => {
  it('keeps HEAD_BAR access consistent with route and variance boundaries', () => {
    const head = { role: 'Bar', sub_role: 'HEAD_BAR' };
    expect(resolveInternalRole(head)).toBe('Head Bar');
    expect(canUploadEsbSales(resolveDashboardRole(head))).toBe(true);
    expect(canWriteVarianceNotes(resolveDashboardRole(head))).toBe(true);
    expect(canUploadEsbSales(resolveDashboardRole({ role: 'Bar' }))).toBe(false);
  });

  it('prioritizes an explicit recipe ID and preserves each sale date', () => {
    const chosen = { [esbMenuKey(item)]: { type: 'map', target: { kind: 'recipe', id: 101 } } };
    const later = { ...item, salesDate: '2026-10-05', qty: 2 };
    const output = buildESBProjections([item, later], recipes, [beans, water], chosen);
    expect(output.expectedByDay).toEqual([
      { material_id: 11, sales_date: '2026-10-01', stock_unit: 'pcs', expected_qty: 1, expected_cost_value: 2300, total_sold: 1 },
      { material_id: 11, sales_date: '2026-10-05', stock_unit: 'pcs', expected_qty: 2, expected_cost_value: 4600, total_sold: 2 }
    ]);
    expect(item.menu_code).toBe('SRC');
  });

  it('honors an explicit ignore and keeps the revenue', () => {
    const result = buildESBProjections([item], recipes, [beans, water], { [esbMenuKey(item)]: { type: 'ignore' } });
    expect(result.expectedByDay).toEqual([]);
    expect(result.salesByDate).toEqual([{ sales_date: '2026-10-01', amount: 12000 }]);
  });

  it('requires a manual choice when exact code and exact name give different recipes', () => {
    const output = buildESBProjections([item], recipes, [beans, water]);
    expect(output.expectedByDay).toEqual([]);
    expect(output.unmappedItems).toEqual(['Air Mineral']);
    expect(output.dataIssues[0]).toContain('beberapa target');
  });

  it('uses a source hash insensitive to order and separated by branch', async () => {
    const later = { ...item, salesDate: '2026-10-05' };
    const first = await esbDatasetHash('BSD', [item, later]);
    expect(await esbDatasetHash('BSD', [later, item])).toBe(first);
    expect(await esbDatasetHash('Kasuna', [item, later])).not.toBe(first);
    expect(await esbDatasetHash('BSD', [later, item, item])).not.toBe(first);
    expect(await esbDatasetHash('BSD', [{ ...item, source_category: 'Drink', category: 'Minuman' }, later])).toBe(first);
  });
});
