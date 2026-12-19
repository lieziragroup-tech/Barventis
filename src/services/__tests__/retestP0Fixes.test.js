import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { summarizeOwnerPeriodMetrics, isInterBranchDispatchOut } from '../ownerPeriodMetrics';
import { transferItemName, transferItemUnit } from '../transferItemLabel';
import { hppDeficit, hppFormulaValue } from '../hppFormula';

const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock('../../lib/supabase', () => ({ supabase: { from, rpc }, isAdminRole: () => false }));

const here = dirname(fileURLToPath(import.meta.url));
const migration = readFileSync(
  resolve(here, '../../../supabase/migrations/20261219000000_fix_retest_p0_ibt_audit_wac_owner_expense.sql'),
  'utf8',
);
const fn = (name) => {
  const start = migration.indexOf(`FUNCTION public.${name}`);
  expect(start, `fungsi ${name} ada di migrasi`).toBeGreaterThan(-1);
  const next = migration.indexOf('CREATE OR REPLACE FUNCTION', start + 10);
  return migration.slice(start, next === -1 ? undefined : next);
};

describe('F-3 Pengeluaran aktual Owner tidak menghitung mutasi antar cabang', () => {
  const period = '2026-12';
  const dispatch = { date: '2026-12-19', type: 'OUT', amount: -104880, source_module: 'inter_branch_dispatch' };

  it('mengabaikan OUT inter_branch_dispatch (Central murni mutasi -> jatuh ke belanja)', () => {
    const central = [dispatch, { ...dispatch, amount: -17 }, { date: '2026-12-13', type: 'PURCHASE_IN', amount: 18 }];
    expect(summarizeOwnerPeriodMetrics(central, period)).toEqual({ actualExpense: 18, wasteLoss: 0 });
  });

  it('tetap menghitung OUT pemakaian biasa dan limbah', () => {
    const kasuna = [
      { date: '2026-12-02', type: 'OUT', amount: -12000, source_module: 'daily_inventory' },
      { date: '2026-12-02', type: 'WASTE', amount: -300, source_module: 'waste' },
      dispatch,
    ];
    expect(summarizeOwnerPeriodMetrics(kasuna, period)).toEqual({ actualExpense: 12000, wasteLoss: 300 });
  });

  it('transaksi tanpa source_module (data lama) diperlakukan seperti sebelumnya', () => {
    expect(isInterBranchDispatchOut({ type: 'OUT', amount: -5 })).toBe(false);
    expect(summarizeOwnerPeriodMetrics([{ date: '2026-12-01', type: 'out', amount: -5 }], period).actualExpense).toBe(5);
  });

  it('hanya OUT yang dikecualikan, IN penerimaan tidak pernah dihitung', () => {
    const rows = [{ date: '2026-12-19', type: 'IN', amount: 104880, source_module: 'inter_branch_receipt' }];
    expect(summarizeOwnerPeriodMetrics(rows, period)).toEqual({ actualExpense: 0, wasteLoss: 0 });
  });

  it('SQL v19 memakai aturan yang sama (satu sumber kebenaran)', () => {
    const body = fn('get_owner_dashboard_finance_v19');
    expect(body).toContain("t.type = 'OUT' AND t.source_module IS NOT DISTINCT FROM 'inter_branch_dispatch'");
  });
});

describe('F-7 Nama bahan dan satuan di form terima', () => {
  it('memakai snapshot kolom walau relasi materials null (RLS cabang penerima)', () => {
    const item = { material_name: 'Gula Pasir', unit: 'gram', materials: null };
    expect(transferItemName(item)).toBe('Gula Pasir');
    expect(transferItemUnit(item, '-')).toBe('gram');
  });

  it('jatuh ke relasi materials untuk kiriman yang belum punya snapshot, lalu ke label bawaan', () => {
    expect(transferItemName({ materials: { name: 'Susu', unit: 'ml' } })).toBe('Susu');
    expect(transferItemUnit({ materials: { name: 'Susu', unit: 'ml' } })).toBe('ml');
    expect(transferItemName({}, 'Item')).toBe('Item');
    expect(transferItemUnit({}, '-')).toBe('-');
    expect(transferItemName({ material_name: '  ', materials: null })).toBe('Bahan');
  });

  it('migrasi menambah dan mengisi snapshot, dan dispatch menuliskannya', () => {
    expect(migration).toMatch(/ADD COLUMN IF NOT EXISTS material_name text/);
    expect(migration).toMatch(/ADD COLUMN IF NOT EXISTS unit text/);
    expect(migration).toMatch(/UPDATE public\.inter_branch_transfer_items i\s+SET material_name = m\.name, unit = m\.unit/);
    expect(fn('dispatch_branch_shipment_v15')).toContain('(tenant_id,transfer_id,material_id,qty_dispatched,remarks,material_name,unit,unit_cost)');
  });
});

describe('F-2 Audit trail kirim/terima antar cabang', () => {
  it('dispatch menulis satu audit INTER_BRANCH_DISPATCH setelah retry idempoten sudah keluar lebih awal', () => {
    const body = fn('dispatch_branch_shipment_v15');
    const auditAt = body.indexOf("'INTER_BRANCH_DISPATCH'");
    expect(auditAt).toBeGreaterThan(-1);
    expect(body.match(/INSERT INTO public\.audit_logs/g)).toHaveLength(1);
    expect(body.indexOf('IF FOUND THEN RETURN v_header; END IF;')).toBeLessThan(auditAt);
    expect(body.indexOf("SET status='DISPATCHED'")).toBeLessThan(auditAt);
  });

  it('receive menulis satu audit INTER_BRANCH_RECEIVE setelah early-return RECEIVED/VARIANCE_FLAGGED', () => {
    const body = fn('receive_branch_shipment_v15');
    const auditAt = body.indexOf("'INTER_BRANCH_RECEIVE'");
    expect(auditAt).toBeGreaterThan(-1);
    expect(body.match(/INSERT INTO public\.audit_logs/g)).toHaveLength(1);
    expect(body.indexOf("IN ('RECEIVED','VARIANCE_FLAGGED') THEN RETURN v_header")).toBeLessThan(auditAt);
  });

  it('audit memakai kolom yang ada di audit_logs (record_id bigint tidak dipakai untuk uuid)', () => {
    for (const name of ['dispatch_branch_shipment_v15', 'receive_branch_shipment_v15']) {
      const body = fn(name);
      expect(body).toContain('target_entity,target_id,actor_name');
      expect(body).not.toMatch(/audit_logs\([^)]*record_id/);
    }
  });
});

describe('F-4 Nilai mutasi memakai WAC lokasi sumber', () => {
  it('dispatch mengambil average_unit_cost lokasi CENTRAL dan menyimpan unit_cost_snapshot', () => {
    const body = fn('dispatch_branch_shipment_v15');
    expect(body).toContain('FROM public.material_location_costs c');
    expect(body).toContain("c.location='CENTRAL'::public.stock_location");
    expect(body).toContain('v_unit_cost := COALESCE(v_wac, v_price, 0);');
    expect(body).toContain('round(v_qty*v_unit_cost),v_unit_cost');
    expect(body).not.toContain('round(v_qty*v_price)');
  });

  it('penerimaan memakai biaya satuan yang sama dengan OUT (snapshot item), fallback harga terakhir', () => {
    const body = fn('receive_branch_shipment_v15');
    expect(body).toContain('COALESCE(NULLIF(v_item.unit_cost,0), v_source.new_price, v_source.price, 0)');
    expect(body).toContain('round(v_qty * v_unit_cost),v_unit_cost');
  });

  it('semua fungsi tetap SECURITY DEFINER, di-REVOKE dari PUBLIC dan dibungkus transaksi', () => {
    expect(migration.match(/SECURITY DEFINER/g)?.length).toBeGreaterThanOrEqual(3);
    expect(migration).toMatch(/^BEGIN;/m);
    expect(migration).toMatch(/^COMMIT;/m);
    for (const sig of ['dispatch_branch_shipment_v15(uuid,uuid,jsonb,text,bigint)', 'receive_branch_shipment_v15(uuid,jsonb,text)', 'get_owner_dashboard_finance_v19(date,date)']) {
      expect(migration).toContain(`REVOKE ALL ON FUNCTION public.${sig} FROM PUBLIC, anon;`);
      expect(migration).toContain(`GRANT EXECUTE ON FUNCTION public.${sig} TO authenticated;`);
    }
  });
});

describe('O-d Audit Trail urut terbaru dulu', () => {
  const calls = [];
  const builder = (result) => {
    const chain = {};
    for (const m of ['select', 'eq', 'not', 'or', 'ilike']) chain[m] = vi.fn(() => chain);
    chain.order = vi.fn((col, opts) => { calls.push([col, opts?.ascending]); return chain; });
    chain.limit = vi.fn(() => Promise.resolve(result));
    chain.range = vi.fn(() => Promise.resolve({ ...result, count: 0 }));
    return chain;
  };

  beforeEach(() => {
    calls.length = 0;
    vi.resetAllMocks();
    api.setSessionData('tenant-a', 'owner-a', null, null, null, false, 'branch-a', 'Owner');
  });

  it('getAuditLogsPaged mengurutkan created_at lalu id menurun sebelum paginasi', async () => {
    from.mockImplementation(() => builder({ data: [], error: null }));
    await api.getAuditLogsPaged({ page: 1, pageSize: 20 });
    expect(calls).toEqual([['created_at', false], ['id', false]]);
  });

  it('getAuditLogs dan getSuperAdminAuditLogsPaged ikut mengurutkan menurun', async () => {
    from.mockImplementation(() => builder({ data: [], error: null }));
    await api.getAuditLogs();
    expect(calls).toEqual([['created_at', false], ['id', false]]);
    calls.length = 0;
    await api.getSuperAdminAuditLogsPaged({ page: 1, pageSize: 20 });
    expect(calls).toEqual([['created_at', false], ['id', false]]);
  });
});

describe('O-c HPP negatif tidak disembunyikan', () => {
  it('menghitung kekurangan dari rumus Stok Awal + Belanja - Stok Akhir', () => {
    expect(hppFormulaValue(23492769, 44000, 42628499)).toBe(-19091730);
    expect(hppDeficit(23492769, 44000, 42628499)).toBe(19091730);
  });

  it('tidak ada peringatan saat hasil >= 0 atau input kosong', () => {
    expect(hppDeficit(100, 50, 30)).toBe(0);
    expect(hppDeficit(100, 0, 100)).toBe(0);
    expect(hppDeficit(undefined, null, 'x')).toBe(0);
  });
});
