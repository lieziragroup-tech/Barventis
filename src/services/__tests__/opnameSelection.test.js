// Impor berulang meninggalkan beberapa opname APPROVED untuk periode dan lokasi yang sama, sebagian tanpa item.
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

const header = (id, location, createdAt, extra = {}) => ({
  id, tenant_id: TENANT, branch_id: 'b1', period_month: 8, period_year: 2026, status: 'APPROVED', location, approved_at: null, created_at: createdAt, ...extra,
});
const item = (id, opnameId, value) => ({ id, branch_id: 'b1', opname_id: opnameId, material_id: id, physical_qty: 1, valuation_snapshot: value, valuation_is_estimated: false });

// Yang kosong dibuat paling baru, jadi "ambil yang terbaru" akan memilihnya.
const headers = [
  header(1, 'RESTO', '2026-08-31T10:00:00Z'),
  header(2, 'RESTO', '2026-08-31T12:00:00Z'),
  header(3, 'CENTRAL', '2026-08-31T10:00:00Z'),
  header(4, 'CENTRAL', '2026-08-31T12:00:00Z'),
];
const items = [item(1, 1, 5000), item(2, 3, 3000)];
const tables = {
  users: [owner],
  stock_opnames: headers,
  stock_opname_items: items,
  daily_inventories: [{ id: 1, tenant_id: TENANT, branch_id: 'b1', date: '2026-08-31', location: 'RESTO', status: 'closed' }],
  daily_inventory_items: [{ id: 1, tenant_id: TENANT, branch_id: 'b1', inventory_id: 1, material_id: 1, closing_qty: 1, unit_cost_snapshot: 999, out_qty: 0, usage_value: 0 }],
};

describe('opname kosong dilewati', () => {
  it('Stok Akhir Cost Control memakai opname berisi dari kedua lokasi, bukan EOD', async () => {
    db.client = createCappedSupabase({ tables });
    const { metrics } = await api.getCostControlReport('2026-08');
    expect(metrics.closing_stock).toBe(8000);
  });

  it('Stok Awal bulan berikutnya memakai opname berisi yang sama', async () => {
    db.client = createCappedSupabase({ tables });
    const { metrics } = await api.getCostControlReport('2026-09');
    expect(metrics.opening_stock).toBe(8000);
    expect(metrics.opening_stock_backcalculated).toBe(false);
  });

  it('Laporan Barista membaca opname berisi walau ada beberapa baris, untuk bulan ini dan bulan lalu', async () => {
    const withItems = headers.map(h => ({ ...h, stock_opname_items: items.filter(i => i.opname_id === h.id) }));
    db.client = createCappedSupabase({ tables: { users: [owner], stock_opnames: withItems } });

    const august = await api.getBaristaReportData(8, 2026, 'b1');
    expect(august.opnameResto?.id).toBe(1);
    expect(august.opnameCentral?.id).toBe(3);

    const september = await api.getBaristaReportData(9, 2026, 'b1');
    expect(september.prevOpnameResto?.id).toBe(1);
    expect(september.prevOpnameCentral?.id).toBe(3);
  });

  it('Laporan Barista tetap menampilkan satu-satunya draft', async () => {
    db.client = createCappedSupabase({ tables: { users: [owner], stock_opnames: [header(7, 'RESTO', '2026-08-31T10:00:00Z', { status: 'DRAFT', stock_opname_items: [] })] } });
    const august = await api.getBaristaReportData(8, 2026, 'b1');
    expect(august.opnameResto?.id).toBe(7);
    expect(august.opnameCentral).toBeNull();
  });
});
