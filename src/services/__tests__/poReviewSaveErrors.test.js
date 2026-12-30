import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';

const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock('../../lib/supabase', () => ({ supabase: { from, rpc }, isAdminRole: () => false }));

const items = [{ material_id: 2, qty: 3, unit_price: 500 }];
const oldPo = { id: 10, invoice_no: 'PO-10', supplier: 'sup lama', total: 100, notes: '', workflow_status: 'ON_REVIEW', invoice_items: items };

/** Tabel palsu: mencatat tulisan dan mengembalikan error yang diminta per operasi. */
function fakeDb(errors = {}) {
  const writes = [];
  from.mockImplementation((table) => {
    let op = 'select';
    let payload;
    const result = () => {
      if (op !== 'select') writes.push(`${op} ${table}`);
      const error = errors[`${op} ${table}`] || null;
      const data = table === 'invoices' ? { ...oldPo, ...payload } : null;
      return { data: error ? null : data, error };
    };
    const chain = {};
    for (const m of ['select', 'eq', 'in', 'order', 'limit']) chain[m] = () => chain;
    for (const m of ['insert', 'update', 'delete', 'upsert']) {
      chain[m] = (value) => { op = m; payload = Array.isArray(value) ? undefined : value; return chain; };
    }
    chain.single = () => Promise.resolve(result());
    chain.maybeSingle = chain.single;
    chain.then = (resolve, reject) => Promise.resolve(result()).then(resolve, reject);
    return chain;
  });
  return writes;
}

const save = () => api.updatePoWorkflowAndSupplier(10, { workflow_status: 'ON_REVIEW', supplier: 'sup baru', items });
const rls = { message: 'new row violates row-level security policy for table "invoice_items"' };

describe('Menyimpan tinjauan atau checklist PO: baris diganti utuh atau tidak sama sekali', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    rpc.mockResolvedValue({ data: null, error: null });
    api.setSessionData('tenant-a', 'user-a', null, null, null, false, 'branch-b', 'Purchasing');
  });

  it('baris diganti lewat satu fungsi database, bukan hapus lalu tulis terpisah', async () => {
    const writes = fakeDb();
    await expect(save()).resolves.toMatchObject({ total: 1500, supplier: 'sup baru' });
    expect(rpc).toHaveBeenCalledWith('replace_po_items_v1', { p_invoice_id: 10, p_items: items });
    expect(writes.filter((w) => w.includes('invoice'))).toEqual(['update invoices']);
  });

  it('penggantian baris gagal: error dilaporkan, kepala PO tidak diubah', async () => {
    const writes = fakeDb();
    rpc.mockResolvedValue({ data: null, error: rls });
    await expect(save()).rejects.toThrow('Gagal memperbarui barang PO: ' + rls.message);
    expect(writes).toEqual([]);
  });

  const absent = { material_id: 3, qty: 0, unit_price: 100, not_arrived: true };

  it('tanda tidak datang diteruskan ke replace_po_items_v1', async () => {
    fakeDb();
    await expect(api.updatePoWorkflowAndSupplier(10, { workflow_status: 'ON_CHECKED', items: [...items, absent] }))
      .resolves.toMatchObject({ total: 1500 });
    expect(rpc).toHaveBeenCalledWith('replace_po_items_v1', { p_invoice_id: 10, p_items: [...items, absent] });
  });

  it('tanda tidak datang diteruskan ke pemeriksaan PO Central', async () => {
    const found = { eq: () => found, single: () => Promise.resolve({ data: { ...oldPo, location: 'CENTRAL' }, error: null }) };
    rpc.mockImplementation((name) => (name === 'list_central_purchase_orders_v16' ? found : Promise.resolve({ data: null, error: null })));
    const lines = [{ id: 1, qty: 3, unit_price: 500, not_arrived: false, material_id: 2 }, { id: 2, ...absent }];
    await api.updatePoWorkflowAndSupplier(10, { workflow_status: 'ON_CHECKED', items: lines, centralReceipt: true });
    expect(rpc).toHaveBeenCalledWith('check_central_purchase_order_v17', expect.objectContaining({
      p_items: [{ id: 1, qty: 3, unit_price: 500 }, { id: 2, qty: 0, unit_price: 100, not_arrived: true }],
    }));
  });

  it.each([['Resto', false], ['Central', true]])('jumlah 0 pada PO %s: ditolak sebelum ada tulisan apa pun', async (_, centralReceipt) => {
    const writes = fakeDb();
    const withZero = [...items, { material_id: 3, qty: 0, unit_price: 1, item_name: 'Gula Aren' }];
    await expect(api.updatePoWorkflowAndSupplier(10, { workflow_status: 'ON_CHECKED', items: withZero, centralReceipt }))
      .rejects.toThrow('Jumlah barang PO harus lebih dari 0: Gula Aren.');
    expect(writes).toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
  });
});
