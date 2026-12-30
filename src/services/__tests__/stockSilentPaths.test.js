// D5: database menolak staf yang menaikkan stok dengan tulisan langsung. Jalur aplikasi harus memakai
// adjust_material_stock (menulis kartu stok) dan tidak boleh meninggalkan perubahan setengah jalan.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const state = vi.hoisted(() => ({ ops: [], rpcCalls: [], existing: [], rpcErrors: {}, writeErrors: {} }));

vi.mock('@supabase/supabase-js', () => {
  const respond = (ctx) => {
    const error = state.writeErrors[`${ctx.table}.${ctx.op}`];
    if (error) return { data: null, error: { message: error } };
    if (ctx.table === 'users') return { data: { tenant_id: 'tenant-1', branch_id: 'branch-1', role: 'Bar' }, error: null };
    if (ctx.op === 'insert') {
      const row = Array.isArray(ctx.payload) ? ctx.payload[0] : ctx.payload;
      return { data: { id: 77, ...row }, error: null };
    }
    if (ctx.table === 'materials' && ctx.op === 'select') {
      // Hanya kolom yang diminta yang dikembalikan, seperti PostgREST.
      const columns = ctx.columns && ctx.columns !== '*' ? ctx.columns.split(',').map((c) => c.trim()) : null;
      const rows = state.existing.map((row) => (columns
        ? Object.fromEntries(columns.map((c) => [c, row[c]]))
        : row));
      return { data: ctx.one ? rows[0] ?? null : rows, error: null };
    }
    if (ctx.table === 'transactions' && ctx.op === 'select') {
      return { data: { id: 5, type: 'PURCHASE_IN', qty: 10, material_id: 3, amount: 1000, date: '2026-12-01', branch_id: 'branch-1' }, error: null };
    }
    return { data: ctx.one ? null : [], error: null };
  };

  const builder = (table) => {
    const ctx = { table, op: 'select', payload: null, columns: null, one: false };
    const chain = {};
    for (const m of ['eq', 'neq', 'in', 'gt', 'gte', 'lt', 'lte', 'ilike', 'or', 'not', 'is', 'order', 'limit', 'range']) {
      chain[m] = () => chain;
    }
    chain.select = (columns) => { if (ctx.op === 'select') ctx.columns = columns; return chain; };
    for (const m of ['insert', 'update', 'delete', 'upsert']) {
      chain[m] = (payload) => { ctx.op = m; ctx.payload = payload; state.ops.push(ctx); return chain; };
    }
    chain.single = async () => { ctx.one = true; return respond(ctx); };
    chain.maybeSingle = async () => { ctx.one = true; return respond(ctx); };
    chain.then = (resolve, reject) => Promise.resolve(respond(ctx)).then(resolve, reject);
    return chain;
  };

  return {
    createClient: () => ({
      from: (table) => builder(table),
      rpc: async (name, args) => {
        state.rpcCalls.push({ name, args });
        const error = state.rpcErrors[name];
        return error ? { data: null, error: { message: error } } : { data: { ok: true }, error: null };
      },
      auth: {
        getSession: async () => ({ data: { session: { user: { id: 'user-1' } } } }),
        getUser: async () => ({ data: { user: { id: 'user-1' } } }),
      },
    }),
  };
});

import { api } from '../api';

const writesTo = (table) => state.ops.filter((o) => o.table === table).map((o) => (Array.isArray(o.payload) ? o.payload[0] : o.payload));
const stockCalls = () => state.rpcCalls.filter((c) => c.name === 'adjust_material_stock').map((c) => c.args);

beforeEach(() => {
  state.ops.length = 0;
  state.rpcCalls.length = 0;
  state.existing = [];
  state.rpcErrors = {};
  state.writeErrors = {};
});

describe('bahan baru dengan stok awal', () => {
  it('disimpan tanpa stok lalu stok awalnya dicatat lewat mutasi masuk', async () => {
    const created = await api.createMaterial({ name: 'Gula', category: 'Bahan', unit: 'kg', qty_resto: 10, qty_central: 4 });

    expect(writesTo('materials')[0]).toMatchObject({ qty_resto: 0, qty_central: 0 });
    expect(stockCalls()).toEqual([
      expect.objectContaining({ p_material_id: 77, p_tenant_id: 'tenant-1', p_type: 'IN', p_location: 'RESTO', p_qty: 10 }),
      expect.objectContaining({ p_type: 'IN', p_location: 'CENTRAL', p_qty: 4 }),
    ]);
    expect(created).toMatchObject({ qty_resto: 10, qty_central: 4 });
  });

  it('tanpa stok awal tidak membuat kartu', async () => {
    await api.createMaterial({ name: 'Garam', category: 'Bahan', unit: 'kg' });
    expect(stockCalls()).toEqual([]);
  });

  it('menjelaskan bahwa bahan tersimpan bila stok awal gagal dicatat', async () => {
    state.rpcErrors.adjust_material_stock = 'Periode sudah dikunci';
    await expect(api.createMaterial({ name: 'Teh', category: 'Bahan', unit: 'kg', qty_resto: 2 }))
      .rejects.toThrow(/Bahan "Teh" tersimpan.*Periode sudah dikunci/);
  });
});

describe('impor bahan', () => {
  const existing = { id: 3, name: 'Susu', sku: null, qty_resto: 5, qty_central: 0 };

  it('mencatat stok bahan baru lewat mutasi masuk, bukan tulisan langsung', async () => {
    const result = await api.bulkImportMaterials([{ name: 'Sirup', unit: 'btl', qty_central: '4' }]);

    expect(writesTo('materials')[0]).not.toHaveProperty('qty_central');
    expect(writesTo('materials')[0]).not.toHaveProperty('qty_resto');
    expect(stockCalls()).toEqual([expect.objectContaining({ p_material_id: 77, p_type: 'IN', p_location: 'CENTRAL', p_qty: 4 })]);
    expect(result).toMatchObject({ success: 1, failed: 0 });
  });

  it('mencatat perubahan stok bahan lama sebagai penyesuaian opname', async () => {
    state.existing = [existing];
    await api.bulkImportMaterials([{ name: 'Susu', qty_resto: '12' }]);

    expect(writesTo('materials')[0]).not.toHaveProperty('qty_resto');
    expect(stockCalls()).toEqual([expect.objectContaining({ p_material_id: 3, p_type: 'OPNAME_ADJ', p_location: 'RESTO', p_qty: 12 })]);
  });

  it('mengosongkan stok bila file berisi 0', async () => {
    state.existing = [existing];
    await api.bulkImportMaterials([{ name: 'Susu', qty_resto: 0 }]);
    expect(stockCalls()).toEqual([expect.objectContaining({ p_type: 'OPNAME_ADJ', p_qty: 0 })]);
  });

  it('tidak membuat kartu bila angka stok sama atau kolomnya kosong', async () => {
    state.existing = [existing];
    await api.bulkImportMaterials([{ name: 'Susu', qty_resto: 5, qty_central: '' }]);
    expect(stockCalls()).toEqual([]);
  });

  it('menghitung baris sebagai gagal bila stoknya ditolak', async () => {
    state.existing = [existing];
    state.rpcErrors.adjust_material_stock = 'Periode sudah dikunci';
    const result = await api.bulkImportMaterials([{ name: 'Susu', qty_resto: 9 }]);

    expect(result).toMatchObject({ success: 0, failed: 1 });
    expect(result.errors[0].error).toMatch(/stok tidak diubah.*Periode sudah dikunci/i);
  });
});

describe('perubahan yang ditolak tidak boleh setengah jalan', () => {
  it('edit transaksi: stok tidak disentuh bila kartu stok ditolak', async () => {
    state.writeErrors['transactions.update'] = 'AUTH: Kartu stok tidak boleh diubah';

    await expect(api.editTransactionAndAdjustStock(5, { qty: 8, unit_price: 100 }))
      .rejects.toThrow(/Kartu stok tidak boleh diubah/);
    expect(state.rpcCalls.filter((c) => c.name === 'deduct_stock_atomic')).toEqual([]);
  });

  it('mutasi masuk: pesan penyebab asli tidak hilang saat jalur cadangan ditolak', async () => {
    state.existing = [{ id: 3, name: 'Susu', qty_resto: 5, qty_central: 0, price: 10 }];
    state.rpcErrors.adjust_material_stock = 'Periode sudah dikunci';
    state.writeErrors['materials.update'] = 'AUTH: Stok tidak boleh ditambah langsung.';

    await expect(api.adjustStock(3, { location: 'RESTO', type: 'IN', qty: 1, notes: 'koreksi' }))
      .rejects.toThrow(/Periode sudah dikunci/);
  });
});

describe('reset data mandiri', () => {
  const options = { resetPos: true, resetStockHistory: true, resetPurchasing: true };
  const deletedTables = () => state.ops.filter((o) => o.op === 'delete').map((o) => o.table);

  it('tidak menghapus apa pun bila kartu stok ditolak', async () => {
    state.writeErrors['transactions.delete'] = 'AUTH: Kartu stok tidak boleh diubah atau dihapus langsung.';

    await expect(api.executeTenantResetImmediate('tenant-1', options)).rejects.toThrow(/Reset dibatalkan.*Kartu stok/);
    expect(deletedTables()).toEqual(['transactions']);
  });

  it('tetap menghapus kartu stok dan data lain bila diizinkan', async () => {
    await api.executeTenantResetImmediate('tenant-1', options);
    expect(deletedTables()).toEqual(expect.arrayContaining(['transactions', 'purchase_entries', 'invoices', 'daily_inventories', 'pos_orders']));
  });
});
