// QA B-01: stok awal dan stok akhir harus dari akhir bulan yang benar dan lokasi yang sama.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { closingWindow, findMissingStock } from '../costStockSnapshot';
import { createCappedSupabase } from './helpers/cappedSupabase';

const T = 'tenant-1';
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

const report = async (month, tables) => {
  db.client = createCappedSupabase({
    tables: {
      users: [{ id: 'user-1', tenant_id: T, branch_id: null, role: 'Admin / Owner' }],
      materials: [{ id: 1, tenant_id: T, is_active: true, name: 'Susu', unit: 'pck', qty_resto: 4, qty_central: 2 }],
      material_location_costs: ['RESTO', 'CENTRAL'].map(location => ({ tenant_id: T, material_id: 1, location, average_unit_cost: 1000, is_opening_estimated: false })),
      transactions: [
        { id: 1, tenant_id: T, type: 'PURCHASE_IN', amount: 3000, date: `${month}-01`, material_id: 1, is_reversed: false },
        { id: 2, tenant_id: T, type: 'POS_SALE', amount: 20000, date: `${month}-01`, is_reversed: false },
      ],
      ...tables,
    },
  });
  return (await api.getCostControlReport(month)).metrics;
};
const eod = (id, date, qty, location = 'RESTO') => ({
  header: { id, tenant_id: T, date, location, status: 'closed' },
  item: { id, tenant_id: T, inventory_id: id, material_id: 1, closing_qty: qty, out_qty: 0, unit_cost_snapshot: 1000 },
});
const days = (...list) => ({ daily_inventories: list.map(d => d.header), daily_inventory_items: list.map(d => d.item) });
const opname = (id, month, year, qty, location = 'RESTO') => ({
  header: { id, tenant_id: T, period_month: month, period_year: year, status: 'APPROVED', location, approved_at: 'x', created_at: 'x' },
  item: { id, opname_id: id, material_id: 1, physical_qty: qty, book_qty: qty, valuation_snapshot: qty * 1000, valuation_is_estimated: false },
});
const counts = (...list) => ({ stock_opnames: list.map(o => o.header), stock_opname_items: list.map(o => o.item) });

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2027-01-20T05:00:00Z')); });
afterEach(() => vi.useRealTimers());

describe('stok awal dan akhir Biaya Bahan', () => {
  it('tidak memakai closing lama (31 Agustus) sebagai stok awal Januari', async () => {
    const m = await report('2027-01', days(eod(1, '2026-08-31', 9)));
    expect(m.opening_stock_backcalculated).toBe(true);
    expect(m.hpp_missing_stock).toEqual({ opening: ['CENTRAL', 'RESTO'], closing: [] });
    expect([m.total_cogs, m.beverage_cost_pct, m.status]).toEqual([null, null, 'UNKNOWN']);
  });

  it('tidak memakai stok hari ini sebagai stok akhir bulan yang sudah lewat', async () => {
    const m = await report('2026-09', counts(opname(1, 8, 2026, 9)));
    expect(m.closing_stock).toBe(0);
    expect(m.hpp_missing_stock).toEqual({ opening: [], closing: ['RESTO'] });
  });

  it('tidak memakai closing pertengahan bulan sebagai stok akhir', async () => {
    const m = await report('2026-12', days(eod(1, '2026-11-30', 9), eod(2, '2026-12-10', 2)));
    expect(m.hpp_missing_stock).toEqual({ opening: [], closing: ['RESTO'] });
  });

  it('menghitung HPP bulan lewat dari dua closing akhir bulan', async () => {
    const m = await report('2026-12', days(eod(1, '2026-11-30', 9), eod(2, '2026-12-31', 2)));
    expect(m.hpp_missing_stock).toBeNull();
    expect([m.opening_stock, m.closing_stock, m.total_cogs, m.beverage_cost_pct]).toEqual([9000, 2000, 10000, 50]);
  });

  it('melaporkan lokasi yang belum punya stok awal', async () => {
    const m = await report('2027-01', days(eod(1, '2026-12-31', 9)));
    expect(m.hpp_missing_stock).toEqual({ opening: ['CENTRAL'], closing: [] });
  });

  it('menggabungkan Hitung Stok Central dan Stok Harian Resto', async () => {
    const m = await report('2027-01', { ...counts(opname(1, 12, 2026, 5, 'CENTRAL')), ...days(eod(1, '2026-12-31', 9), eod(2, '2027-01-19', 6)) });
    expect(m.hpp_missing_stock).toBeNull();
    expect(m.opening_stock).toBe(14000);
    expect(m.closing_stock).toBe(8000); // Resto 6 dari closing, Central 2 dari stok saat ini
    expect(m.closing_stock_estimated).toBe(true);
    expect(m.total_cogs).toBe(9000);
  });
});

describe('kiriman antar cabang dalam rumus HPP', () => {
  const tx = (id, type, amount, extra = {}) => ({ id, tenant_id: T, type, amount, date: '2026-12-05', material_id: 1, is_reversed: false, ...extra });
  const masuk = tx(11, 'IN', 4000, { source_module: 'inter_branch_receipt' });
  const keluar = tx(12, 'OUT', 1000, { source_module: 'inter_branch_dispatch' });
  const stok = days(eod(1, '2026-11-30', 9), eod(2, '2026-12-31', 2));

  it('menambah kiriman masuk dan mengurangi kiriman keluar', async () => {
    const m = await report('2026-12', { ...stok, transactions: [tx(1, 'PURCHASE_IN', 3000), masuk, keluar] });
    expect([m.transfers_in, m.transfers_out]).toEqual([4000, 1000]);
    expect(m.total_cogs).toBe(13000); // 9000 + 3000 + 4000 - 1000 - 2000
  });

  it('mengenali kiriman keluar bernilai negatif dan catatan lama tanpa penanda', async () => {
    const m = await report('2026-12', { ...stok, transactions: [
      tx(1, 'OUT', -1000, { source_module: 'inter_branch_dispatch' }),
      tx(2, 'IN', 500, { notes: 'Terima Antar Cabang (IBT-1)' }),
      tx(3, 'OUT', 200, { notes: 'Kirim Antar Cabang (IBT-1)' }),
    ] });
    expect([m.transfers_in, m.transfers_out]).toEqual([500, 1200]);
  });

  it('tidak menghitung transfer dalam cabang, mutasi manual, dan yang dibatalkan', async () => {
    const m = await report('2026-12', { ...stok, transactions: [
      tx(1, 'TRANSFER', 333, { source_module: 'transfer', notes: 'Transfer [CENTRAL ➔ RESTO] IN' }),
      tx(2, 'TRANSFER_REQUEST', 333), tx(3, 'IN', 333), tx(4, 'OUT', 333),
      tx(5, 'IN', 333, { source_module: 'manual_in', notes: 'Terima Antar Cabang (salah tulis)' }),
      { ...masuk, is_reversed: true },
    ] });
    expect([m.transfers_in, m.transfers_out]).toEqual([0, 0]);
    expect(m.total_cogs).toBe(7000);
  });

  it('ikut memperhitungkan kiriman saat stok awal dihitung mundur', async () => {
    const closing = eod(2, '2026-12-31', 2);
    const m = await report('2026-12', {
      daily_inventories: [closing.header], daily_inventory_items: [{ ...closing.item, usage_value: 6000 }],
      transactions: [tx(1, 'PURCHASE_IN', 3000), masuk, keluar],
    });
    expect(m.opening_stock).toBe(2000); // 6000 + 2000 - 3000 - 4000 + 1000
    expect(m.total_cogs).toBe(6000);
  });
});

it('jendela closing: akhir bulan lewat, atau hari ini untuk bulan berjalan', () => {
  expect(closingWindow(2026, 12, '2027-01-20')).toEqual({ from: '2026-12-29', to: '2026-12-31' });
  expect(closingWindow(2027, 1, '2027-01-20')).toEqual({ from: '2027-01-18', to: '2027-01-20' });
  expect(closingWindow(2027, 1, '2027-01-02')).toEqual({ from: '2027-01-01', to: '2027-01-02' });
});

it('hitung mundur tetap boleh tampil bila ada pemakaian harian', () => {
  const closing = [{ location: 'RESTO', value: 10 }];
  expect(findMissingStock([], closing, true)).toBeNull();
  expect(findMissingStock([], closing, false)).toEqual({ opening: ['RESTO'], closing: [] });
});
