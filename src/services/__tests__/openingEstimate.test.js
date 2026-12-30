import { describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { createCappedSupabase } from './helpers/cappedSupabase';

const TENANT = 'tenant-1';
const owner = { id: 'user-1', tenant_id: TENANT, branch_id: null, role: 'Admin / Owner' };

const db = vi.hoisted(() => ({ client: null }));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (...args) => db.client.from(...args),
    unscopedFrom: (...args) => db.client.unscopedFrom(...args),
    rpc: (...args) => db.client.rpc(...args),
    get auth() { return db.client.auth; },
    get storage() { return db.client.storage; },
  },
  isAdminRole: (role) => role === 'Admin / Owner',
}));

const tables = {
  users: [owner],
  transactions: [{ id: 1, tenant_id: TENANT, type: 'PURCHASE_IN', amount: 1000, qty: 1, date: '2026-08-10', material_id: 1, is_reversed: false }],
  daily_inventories: [{ id: 1, tenant_id: TENANT, date: '2026-08-05', location: 'RESTO', status: 'closed' }],
  daily_inventory_items: [{ id: 1, tenant_id: TENANT, inventory_id: 1, material_id: 1, out_qty: 1, usage_value: 5000, closing_qty: 0 }],
};

describe('asal stok awal pada Cost Control', () => {
  it('menandai stok awal yang dihitung mundur karena belum ada opname atau EOD sebelumnya', async () => {
    db.client = createCappedSupabase({ tables });

    const { metrics } = await api.getCostControlReport('2026-08');

    expect(metrics.opening_stock).toBe(4000);
    expect(metrics.opening_stock_estimated).toBe(true);
    expect(metrics.opening_stock_backcalculated).toBe(true);
  });

  it('tidak menandai hitung mundur bila ada stok opname bulan sebelumnya', async () => {
    db.client = createCappedSupabase({
      tables: {
        ...tables,
        stock_opnames: [{ id: 9, tenant_id: TENANT, period_month: 7, period_year: 2026, status: 'APPROVED', location: 'RESTO', approved_at: '2026-07-31', created_at: '2026-07-31' }],
        stock_opname_items: [{ id: 1, opname_id: 9, material_id: 1, physical_qty: 2, valuation_snapshot: 7000, valuation_is_estimated: false }],
      },
    });

    const { metrics } = await api.getCostControlReport('2026-08');

    expect(metrics.opening_stock).toBe(7000);
    expect(metrics.opening_stock_backcalculated).toBe(false);
  });
});
