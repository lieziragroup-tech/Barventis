import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/supabase', () => ({
  supabase: { from: vi.fn(), rpc: vi.fn() },
  isAdminRole: () => false,
}));

import { supabase } from '../../lib/supabase';
import { api } from '../api';
import { calculatePosUsageGap, expectedUsageCoverageLabel, hasComparableExpectedQuantity, summarizeExpectedUsage } from '../expectedUsageCoverage';
import { evaluatePosComparison } from '../../pages/shared/DailyInventory';

const air = { id: 5794, name: 'Air Mineral', unit: 'pcs', full_pack: 'pcs = 1 pcs' };
const coffee = { id: 5642, name: 'Coffee Bean', unit: 'pck', full_pack: 'pck = 1000 gr' };
const tenant = 'tenant-a';
const branch = 'branch-a';

beforeEach(() => {
  api.setSessionData(tenant, 'operator-a', undefined, undefined, false, branch, 'Head Bar');
  vi.spyOn(api, 'getMaterials').mockResolvedValue([air, coffee]);
});

// Query supabase bisa diurutkan dan dipotong per halaman sebelum di-await.
const pagedQuery = (result) => {
  const query = {};
  for (const method of ['select', 'eq', 'gte', 'lt', 'order', 'range']) query[method] = vi.fn(() => query);
  query.then = callback => Promise.resolve(result).then(callback);
  return query;
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('teori POS Oktober', () => {
  it('menggunakan satu Air Mineral dari tanggal penjualan dan menghitung GAP +1 pcs', async () => {
    supabase.rpc.mockReturnValue(pagedQuery({
      data: [{ material_id: air.id, expected_qty: '1', total_sold: '1', stock_unit: 'pcs', coverage: 'exact' }],
    }));

    const daily = await api.getDailyPosTheoreticalUsage('2026-10-01', branch);
    expect(supabase.rpc).toHaveBeenCalledWith('get_expected_usage_for_range_v18', {
      p_tenant_id: tenant,
      p_branch_id: branch,
      p_start_date: '2026-10-01',
      p_end_date: '2026-10-01',
    });
    expect(supabase.from).not.toHaveBeenCalled();
    expect(daily[air.id].theoretical_stock_qty).toBe(1);
    expect(evaluatePosComparison(air, 2, daily[air.id])).toMatchObject({ diffStockQty: 1, label: 'Selisih +1 pcs' });
    const recap = summarizeExpectedUsage([{ material_id: air.id, expected_qty: 1, stock_unit: 'pcs', coverage: 'exact' }], [air]);
    expect(calculatePosUsageGap(2, recap[air.id].quantity)).toBe(1);
    expect(daily[coffee.id]).toBeUndefined();
    expect(calculatePosUsageGap(2, null)).toBeNull();
    expect(evaluatePosComparison(air, 1, daily[air.id])).toMatchObject({ diffStockQty: 0, label: 'GAP 0 pcs' });
  });

  it('menampilkan teori lama sebagai tidak dapat dialokasikan pada satu hari dan tidak membuat nol palsu', () => {
    const result = summarizeExpectedUsage([
      { material_id: air.id, expected_qty: null, total_sold: null, coverage: 'legacy_unallocated' },
      { material_id: air.id, expected_qty: 1, total_sold: 1, stock_unit: 'pcs', coverage: 'exact' },
    ], [air]);
    expect(hasComparableExpectedQuantity(result[air.id])).toBe(false);
    expect(expectedUsageCoverageLabel(result[air.id].coverage)).toBe('Teori hanya tersedia untuk periode penuh');
    expect(evaluatePosComparison(air, 2, result[air.id]).label).toBe('Teori hanya tersedia per periode');
  });

  it('menjumlahkan batch harian dalam satu unit dan menghentikan perbandingan bila unit berubah', () => {
    const rows = [
      { material_id: coffee.id, expected_qty: '0.02', total_sold: '1', stock_unit: 'pck', coverage: 'exact' },
      { material_id: coffee.id, expected_qty: '0.02', total_sold: '1', stock_unit: 'pck', coverage: 'exact' },
    ];
    expect(summarizeExpectedUsage(rows, [coffee])[coffee.id].quantity).toBeCloseTo(0.04, 8);
    rows.push({ ...rows[0], stock_unit: 'gr' });
    expect(summarizeExpectedUsage(rows, [coffee])[coffee.id].coverage).toBe('unit_mismatch');
  });

  it('tetap menghitung checkout POS internal cabang aktif dengan batas hari WIB', async () => {
    supabase.rpc.mockReturnValue(pagedQuery({ data: [] }));
    const query = pagedQuery({ data: [{ recipe_id: 10, qty: 1 }] });
    supabase.from.mockReturnValue(query);
    vi.spyOn(api, 'getRecipes').mockResolvedValue([{ id: 10, menu_name: 'Latte', ingredients: [
      { material_id: coffee.id, qty_in_use: 20, unit: 'gr' },
    ] }]);
    vi.spyOn(api, '_loadUnitConversionMap').mockResolvedValue(new Map());

    const daily = await api.getDailyPosTheoreticalUsage('2026-10-01', branch);
    expect(supabase.from).toHaveBeenCalledWith('pos_order_items');
    expect(query.eq).toHaveBeenCalledWith('pos_orders.branch_id', branch);
    expect(query.gte).toHaveBeenCalledWith('pos_orders.created_at', '2026-09-30T17:00:00.000Z');
    expect(query.lt).toHaveBeenCalledWith('pos_orders.created_at', '2026-10-01T17:00:00.000Z');
    expect(daily[coffee.id].theoretical_stock_qty).toBeCloseTo(0.02, 8);
  });
});
