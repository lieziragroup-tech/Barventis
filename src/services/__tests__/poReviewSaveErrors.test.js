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

describe('Menyimpan tinjauan PO berhenti bila baris PO gagal ditulis', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    api.setSessionData('tenant-a', 'user-a', null, null, null, false, 'branch-b', 'Purchasing');
  });

  it('gagal menghapus baris lama: error dilaporkan, baris baru dan kepala PO tidak ditulis', async () => {
    const writes = fakeDb({ 'delete invoice_items': { message: 'ditolak' } });
    await expect(save()).rejects.toThrow('Gagal memperbarui barang PO: ditolak');
    expect(writes).toEqual(['delete invoice_items']);
  });

  it('gagal menulis baris baru: error dilaporkan, kepala PO tidak diubah', async () => {
    const writes = fakeDb({ 'insert invoice_items': rls });
    await expect(save()).rejects.toThrow('Gagal memperbarui barang PO: ' + rls.message);
    expect(writes).toEqual(['delete invoice_items', 'insert invoice_items']);
  });

  it('berhasil: total kepala PO mengikuti baris yang tersimpan', async () => {
    const writes = fakeDb();
    await expect(save()).resolves.toMatchObject({ total: 1500, supplier: 'sup baru' });
    expect(writes.slice(0, 3)).toEqual(['delete invoice_items', 'insert invoice_items', 'update invoices']);
  });
});
