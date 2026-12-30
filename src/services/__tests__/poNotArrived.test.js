import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { poItemQtyError, poReceivedLabel } from '../costUtils';

const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock('../../lib/supabase', () => ({ supabase: { from, rpc }, isAdminRole: () => false }));

describe('Jumlah barang PO dengan tanda tidak datang', () => {
  it('angka 0 yang ditandai lolos', () => {
    expect(poItemQtyError([{ item_name: 'Susu', qty: 2 }, { item_name: 'Gula Aren', qty: 0, not_arrived: true }])).toBeNull();
  });

  it('angka 0 atau kosong tanpa tanda menyebut nama barang', () => {
    expect(poItemQtyError([{ item_name: 'Susu', qty: 2 }, { item_name: 'Gula Aren', qty: 0 }]))
      .toBe('Jumlah barang PO harus lebih dari 0: Gula Aren.');
  });

  it('semua barang ditandai diarahkan ke Reject', () => {
    expect(poItemQtyError([{ item_name: 'Susu', qty: 0, not_arrived: true }]))
      .toBe('Minimal satu barang harus datang. Bila tidak ada, tutup checklist lalu pilih Reject.');
  });

  it.each([
    [{ qty: 6 }, '6'],
    [{ qty: 6, ordered_qty: null }, '6'],
    [{ qty: 10, ordered_qty: 10 }, '10'],
    [{ qty: 0, ordered_qty: 2 }, 'Tidak datang'],
    [{ qty: 3, ordered_qty: 5 }, '3 (kurang 2)'],
    [{ qty: 2.7, ordered_qty: 3 }, '2.7 (kurang 0.3)'],
    [{ qty: 12, ordered_qty: 10 }, '12'],
  ])('label jumlah datang %o menjadi %s', (item, label) => {
    expect(poReceivedLabel(item)).toBe(label);
  });
});

/** Tabel palsu: semua baca mengembalikan `rows` untuk tabel yang diminta; tulisan market list dicatat. */
function fakeDb(tables) {
  const writes = [];
  from.mockImplementation((table) => {
    let single = false;
    let op = 'select';
    const result = () => {
      const rows = tables[table] || [];
      return { data: single ? rows[0] ?? null : rows, error: null, count: rows.length };
    };
    const chain = {};
    for (const m of ['select', 'eq', 'neq', 'in', 'is', 'or', 'order', 'limit', 'range', 'gte', 'lte', 'ilike', 'not']) chain[m] = () => chain;
    for (const m of ['insert', 'update', 'delete', 'upsert']) {
      chain[m] = (value) => { op = m; writes.push({ table, op, value }); return chain; };
    }
    chain.single = () => { single = true; return Promise.resolve(result()); };
    chain.maybeSingle = chain.single;
    chain.then = (resolve, reject) => Promise.resolve(result()).then(resolve, reject);
    return chain;
  });
  return writes;
}

const lines = [
  { id: 1, material_id: 1, qty: 10, ordered_qty: 10, unit_price: 100, materials: { name: 'Susu', unit: 'l' } },
  { id: 2, material_id: 2, qty: 0, ordered_qty: 2, unit_price: 900, materials: { name: 'Gula Aren', unit: 'kg' } },
];
const po = { id: 7, invoice_no: 'PO-7', supplier: 'S', status: 'RECEIVED', date: '2026-12-30', total: 1000, notes: '', location: 'RESTO', invoice_items: lines };

describe('Daftar PO dan riwayat harga', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    rpc.mockResolvedValue({ data: null, error: null });
    api.setSessionData('tenant-a', 'user-a', null, null, null, false, 'branch-b', 'Purchasing');
  });

  it('daftar PO membawa angka pesanan', async () => {
    fakeDb({ invoices: [po] });
    const [first] = await api.getInvoices();
    expect(first.items.map((i) => [i.qty, i.ordered_qty])).toEqual([[10, 10], [0, 2]]);
  });

  it('daftar PO berhalaman membawa angka pesanan', async () => {
    fakeDb({ invoices: [po] });
    const result = await api.getInvoicesPaged({ page: 1, pageSize: 10 });
    expect(result.data[0].items.map((i) => i.ordered_qty)).toEqual([10, 2]);
  });

  it('barang tidak datang tidak menjadi harga beli terakhir', async () => {
    fakeDb({ invoices: [po] });
    const { pricesMap } = await api.getLatestInvoiceMaterialPrices();
    expect(Object.keys(pricesMap)).toEqual(['1']);
  });

  it('sinkron harga Market List dari satu PO melewati barang tidak datang', async () => {
    const writes = fakeDb({
      invoices: [po],
      market_list_items: [
        { id: 91, market_list_id: 5, material_id: 1, price: 0, qty: 1, market_lists: { status: 'PENDING', tenant_id: 'tenant-a' } },
        { id: 92, market_list_id: 5, material_id: 2, price: 0, qty: 1, market_lists: { status: 'PENDING', tenant_id: 'tenant-a' } },
      ],
      market_lists: [{ id: 5, status: 'PENDING', tenant_id: 'tenant-a', market_list_items: [] }],
    });
    await api.syncMarketListPricesFromInvoice({ invoiceId: 7 });
    expect(JSON.stringify(writes)).not.toContain('900');
  });
});
