// @vitest-environment jsdom
// Tabel Semua Cabang harus memakai rumus yang sama dengan halaman Biaya Bahan per cabang.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { createCappedSupabase } from './helpers/cappedSupabase';

const T = 'tenant-1';
const db = vi.hoisted(() => ({ client: null }));
// Seperti src/lib/supabase.js: from() selalu menempelkan cabang yang sedang aktif.
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table) => {
      const query = db.client.from(table);
      const select = query.select;
      query.select = (...args) => {
        const q = select(...args);
        const active = window.__activeBranchId;
        return active && !['users', 'branches', 'tenants'].includes(table) ? q.eq('branch_id', active) : q;
      };
      return query;
    },
    unscopedFrom: (...args) => db.client.unscopedFrom(...args),
    rpc: (...args) => db.client.rpc(...args),
    get auth() { return db.client.auth; },
    get storage() { return db.client.storage; },
  },
  isAdminRole: (role) => role === 'Admin / Owner',
}));

const branch = (id, { nov, des, sales = 0, purchases = 0, extra = [] }) => {
  const n = { A: 1, B: 2, C: 3 }[id];
  const base = { tenant_id: T, branch_id: id };
  const tx = (k, type, amount, more = {}) => ({ ...base, id: n * 100 + k, type, amount, date: '2026-12-05', material_id: n, is_reversed: false, ...more });
  const eods = [[1, '2026-11-30', nov], [2, '2026-12-31', des]].filter(([, , qty]) => qty !== undefined);
  return {
    materials: [{ ...base, id: n, is_active: true, name: 'Susu', unit: 'pck', qty_resto: 99, qty_central: 0 }],
    daily_inventories: eods.map(([k, date]) => ({ ...base, id: n * 10 + k, date, location: 'RESTO', status: 'closed' })),
    daily_inventory_items: eods.map(([k, , qty]) => ({ ...base, id: n * 10 + k, inventory_id: n * 10 + k, material_id: n, closing_qty: qty, out_qty: 0, unit_cost_snapshot: 1000 })),
    transactions: [tx(1, 'POS_SALE', sales), tx(2, 'PURCHASE_IN', purchases), ...extra.map((e, i) => tx(10 + i, ...e))],
    summary: { branch_id: id, branch_name: id, is_central: false, pos_sales: 777, actual_cogs: 888, food_cost_pct: 99, stock_valuation: 999 },
  };
};
const load = async (branches, { rpc } = {}) => {
  const all = (key) => branches.flatMap(b => b[key]);
  db.client = createCappedSupabase({
    tables: {
      users: [{ id: 'user-1', tenant_id: T, branch_id: null, role: 'Admin / Owner' }],
      ...Object.fromEntries(['materials', 'daily_inventories', 'daily_inventory_items', 'transactions'].map(k => [k, all(k)])),
    },
    rpcs: { get_owner_multi_branch_summary: () => branches.map(b => b.summary), ...rpc },
  });
  window.__activeBranchId = 'A';
  // Tiruan server mengacak urutan baris.
  return (await api.getMultiBranchCostSummary('2026-12')).sort((a, b) => a.branch_id.localeCompare(b.branch_id));
};

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2027-01-20T05:00:00Z')); });
afterEach(() => { vi.useRealTimers(); delete window.__activeBranchId; });

describe('ringkasan biaya semua cabang', () => {
  it('menghitung cabang yang tidak sedang aktif dengan datanya sendiri', async () => {
    const rows = await load([
      branch('A', { nov: 9, des: 2, sales: 20000, purchases: 3000 }),
      branch('B', { nov: 5, des: 1, sales: 10000, purchases: 1000, extra: [['IN', 2000, { source_module: 'inter_branch_receipt' }]] }),
    ]);
    expect(rows.map(r => [r.branch_id, r.hpp, r.hpp_ratio, r.sales, r.closing_stock, r.hpp_status])).toEqual([
      ['A', 10000, 50, 20000, 2000, 'ok'],
      ['B', 7000, 70, 10000, 1000, 'ok'], // 5000 + 1000 + 2000 - 1000,
    ]);
  });

  it('sama persis dengan laporan per cabang', async () => {
    const [, b] = await load([branch('A', { nov: 9, des: 2 }), branch('B', { nov: 5, des: 1, sales: 10000 })]);
    const { metrics } = await api.getCostControlReport('2026-12', 'B');
    expect([b.hpp, b.hpp_ratio]).toEqual([metrics.total_cogs, metrics.beverage_cost_pct]);
    expect(metrics.total_cogs).toBe(4000);
  });

  it('tidak memberi angka bila hitung stok kurang, rumus negatif, atau tanpa penjualan', async () => {
    const rows = await load([
      branch('A', { nov: 9, sales: 20000 }),
      branch('B', { nov: 1, des: 5, sales: 10000 }),
      branch('C', { nov: 5, des: 1 }),
    ]);
    expect(rows.map(r => [r.hpp_status, r.hpp, r.hpp_ratio, r.closing_stock])).toEqual([
      ['missing', null, null, null],
      ['negative', null, null, 5000],
      ['ok', 4000, null, 1000],
    ]);
  });

  it('kegagalan satu cabang tidak menghapus cabang lain', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const rows = await load([branch('A', { nov: 9, des: 2 }), branch('B', { nov: 5, des: 1 })], {
      rpc: { get_expected_usage_for_range_v18: ({ p_branch_id: id }) => { if (id === 'B') throw new Error('putus'); return []; } },
    });
    warn.mockRestore();
    expect(rows.map(r => [r.hpp_status, r.hpp])).toEqual([['ok', 7000], ['failed', null]]);
    expect(rows[1].sales).toBeNull();
  });
});
