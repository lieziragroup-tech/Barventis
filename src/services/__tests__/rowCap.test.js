import { describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { pettyCashService } from '../modules/stakeholderV4Service';
import { createCappedSupabase } from './helpers/cappedSupabase';

const TENANT = 'tenant-1';
const many = (n, make) => Array.from({ length: n }, (_, i) => make(i + 1));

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

const owner = { id: 'user-1', tenant_id: TENANT, branch_id: null, role: 'Admin / Owner' };
const useData = (tables, rpcs) => {
  db.client = createCappedSupabase({ tables: { users: [owner], ...tables }, rpcs });
  return db.client;
};

const purchaseIn = (id) => ({ id, tenant_id: TENANT, type: 'PURCHASE_IN', amount: 1000, qty: 1, date: '2026-08-10', material_id: 1, is_reversed: false, location: 'RESTO' });

describe('pembacaan di atas 1.000 baris tidak terpotong', () => {
  it('Cost Control menjumlahkan semua pembelian, pemakaian EOD, dan teori POS', async () => {
    const headers = many(10, i => ({ id: i, tenant_id: TENANT, date: '2026-08-05', location: 'RESTO', status: 'closed' }));
    useData({
      transactions: many(1500, purchaseIn),
      daily_inventories: headers,
      daily_inventory_items: many(1500, i => ({ id: i, tenant_id: TENANT, inventory_id: (i % 10) + 1, material_id: 1, out_qty: 1, usage_value: 10, closing_qty: 0 })),
    }, {
      get_expected_usage_for_range_v18: () => many(1200, i => ({ branch_id: 'b1', material_id: i, stock_unit: 'ml', coverage: 'exact', expected_qty: 1, expected_cost_value: 5 })),
    });

    const { metrics } = await api.getCostControlReport('2026-08');

    expect(metrics.purchases).toBe(1500 * 1000);
    expect(metrics.actual_daily_usage_cost).toBe(1500 * 10);
    expect(metrics.theoretical_usage_items).toBe(1200);
    expect(metrics.theoretical_cogs_cost).toBe(1200 * 5);
  });

  it('Dashboard menerima semua transaksi satu periode', async () => {
    useData({ transactions: many(2162, purchaseIn) });
    const rows = await api.getTransactions('2026-08');
    expect(new Set(rows.map(r => r.id)).size).toBe(2162);
  });

  it('Acuan Stok Bulanan menjumlahkan semua pemakaian', async () => {
    useData({
      materials: [{ id: 1, tenant_id: TENANT, name: 'Gula', is_active: true, unit: 'gr' }],
      transactions: many(1500, i => ({ id: i, tenant_id: TENANT, material_id: 1, type: 'OUT', qty: -1, date: '2026-08-10' })),
    });
    const rows = await api.getMonthlyStockAverageFromRealData('2026-08');
    expect(rows[0].total_real_usage).toBe(1500);
  });

  it('total riwayat pembelian mencakup semua baris', async () => {
    useData({ purchase_entries: many(1500, i => ({ id: i, tenant_id: TENANT, is_cancelled: false, qty: 1, unit_price: 2000, date: '2026-08-10', created_at: '2026-08-10' })) });
    const result = await api.getPurchaseEntriesPaged({ period: '2026-08' });
    expect(result.totalNominal).toBe(1500 * 2000);
    expect(result.allMatchingIds).toHaveLength(1500);
  });
});

describe('pembacaan lain yang dijumlahkan juga lengkap', () => {
  const sugar = { id: 1, tenant_id: TENANT, name: 'Gula', is_active: true, unit: 'gr', qty_resto: 9999, qty_central: 0 };

  it('riwayat transfer', async () => {
    useData({ transactions: many(1100, i => ({ id: i, tenant_id: TENANT, type: 'TRANSFER', qty: 1, amount: 0, date: '2026-08-10', material_id: 1, location: 'RESTO' })) });
    await expect(api.getTransfers()).resolves.toHaveLength(1100);
  });

  it('catatan waste', async () => {
    useData({ transactions: many(1100, i => ({ id: i, tenant_id: TENANT, type: 'WASTE', qty: -1, amount: -1, date: '2026-08-10', material_id: 1, location: 'RESTO', is_reversed: false })) });
    await expect(api.getWasteLogs({ period: '2026-08' })).resolves.toHaveLength(1100);
  });

  it('WAC per lokasi', async () => {
    useData({ material_location_costs: many(1100, i => ({ id: i, tenant_id: TENANT, material_id: i, location: 'RESTO', average_unit_cost: 5 })) });
    const map = await api.getLocationAverageCosts();
    expect(Object.keys(map)).toHaveLength(1100);
  });

  it('katalog bahan', async () => {
    useData({ materials: many(1100, i => ({ ...sugar, id: i, name: `Bahan ${i}` })) });
    await expect(api.getMaterials()).resolves.toHaveLength(1100);
  });

  it('stok awal Daily Inventory memperhitungkan semua mutasi sejak closing terakhir', async () => {
    useData({
      materials: [sugar],
      daily_inventories: [{ id: 1, tenant_id: TENANT, date: '2026-08-01', location: 'RESTO', status: 'closed', updated_at: '2026-08-01T12:00:00Z' }],
      daily_inventory_items: [{ id: 1, tenant_id: TENANT, inventory_id: 1, material_id: 1, closing_qty: 5000 }],
      transactions: many(1500, i => ({ id: i, tenant_id: TENANT, material_id: 1, type: 'OUT', qty: -1, date: '2026-08-03', location: 'RESTO', is_reversed: false })),
    });
    const result = await api.getDailyInventoryEodData('2026-08-10', 'RESTO');
    expect(JSON.stringify(result)).toContain('"stok_awal":3500');
  });
});

describe('daftar petty cash', () => {
  it('memuat semua belanja urgent satu bulan', async () => {
    useData({ purchase_entries: many(1100, i => ({ id: i, tenant_id: TENANT, date: '2026-08-10', qty: 1, unit_price: 100, payment_source: 'CASH_URGENT' })) });
    await expect(pettyCashService.listEntries('2026-08')).resolves.toHaveLength(1100);
  });
});

describe('riwayat pembelian: matriks, ekspor, dan halaman', () => {
  const entry = (i) => ({ id: i, tenant_id: TENANT, is_cancelled: false, qty: 1, unit_price: 1, date: '2026-08-10' });

  it('permintaan seluruh baris untuk matriks dan ekspor tidak berhenti di 1.000', async () => {
    useData({ purchase_entries: many(1500, entry) });
    const result = await api.getPurchaseEntriesPaged({ period: '2026-08', pageSize: 100000 });
    expect(result.data).toHaveLength(1500);
    expect(result.totalCount).toBe(1500);
  });

  it('tanggal yang sama tidak membuat baris berulang atau hilang antar halaman', async () => {
    useData({ purchase_entries: many(40, entry) });
    const pages = await Promise.all([1, 2, 3].map(page => api.getPurchaseEntriesPaged({ page, pageSize: 15 })));
    expect(new Set(pages.flatMap(p => p.data.map(r => r.id))).size).toBe(40);
  });
});

describe('cadangan', () => {
  it('memuat Daily Inventory, supplier, dan cabang milik tenant sendiri, semua barisnya', async () => {
    const mine = (id) => ({ id, tenant_id: TENANT });
    useData({
      daily_inventories: [mine(1), { id: 2, tenant_id: 'tenant-lain' }],
      daily_inventory_items: many(1200, mine),
      suppliers: [mine(1)],
      branches: [{ id: 'b1', tenant_id: TENANT }, { id: 'b2', tenant_id: TENANT }],
    });

    const { dataJson } = await api.createBackup();
    const archive = JSON.parse(dataJson);

    expect(archive.daily_inventories).toEqual([mine(1)]);
    expect(archive.daily_inventory_items).toHaveLength(1200);
    expect(archive.suppliers).toHaveLength(1);
    expect(archive.branches).toHaveLength(2);
  });
});
