import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import {
  isPoRejected,
  isPoSpendCountable,
  isPoAwaitingWork,
  normalizePoWorkflow,
} from '../modules/poWorkflowStatus';
import {
  buildLocationCostMap,
  defaultStockLocationForRole,
  ledgerPriceView,
  poStockView,
} from '../stockLedgerView';

const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock('../../lib/supabase', () => ({ supabase: { from, rpc }, isAdminRole: () => false }));

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(resolve(here, rel), 'utf8');
const migration = read('../../../supabase/migrations/20261220000000_fix_po_rejected_guard_central_stock_rpc.sql');
const rollback = read('../../../supabase/rollback/20261220000000_rollback_po_rejected_guard_central_stock_rpc.sql');

beforeEach(() => {
  from.mockReset();
  rpc.mockReset();
});

describe('O-b: workflow_status = CLOSED_REJECTED adalah satu-satunya acuan PO ditolak', () => {
  // Bentuk nyata di DB staging: status tetap SENT, workflow_status CLOSED_REJECTED.
  const closedRejected = { status: 'SENT', workflow_status: 'CLOSED_REJECTED', approval_status: 'CLOSED_REJECTED', total: 1 };

  it('mengenali PO ditolak walau kolom status masih SENT', () => {
    expect(isPoRejected(closedRejected)).toBe(true);
    expect(isPoRejected({ status: 'SENT', workflow_status: 'REJECTED' })).toBe(true);
    expect(isPoRejected({ status: 'SENT', workflow_status: 'ON_CHECKED' })).toBe(false);
    expect(isPoRejected({ status: 'RECEIVED', workflow_status: 'COMPLETED' })).toBe(false);
  });

  it('PO ditolak atau dibatalkan tidak masuk total belanja; PO aktif dan selesai tetap masuk', () => {
    expect(isPoSpendCountable(closedRejected)).toBe(false);
    expect(isPoSpendCountable({ status: 'SENT', workflow_status: 'REJECTED' })).toBe(false);
    expect(isPoSpendCountable({ status: 'CANCELLED', workflow_status: 'REQUESTED' })).toBe(false);
    expect(isPoSpendCountable({ status: 'CANCELLED', workflow_status: 'CANCELED' })).toBe(false);
    expect(isPoSpendCountable({ status: 'SENT', workflow_status: 'IN_ORDER' })).toBe(true);
    expect(isPoSpendCountable({ status: 'RECEIVED', workflow_status: 'COMPLETED' })).toBe(true);
    expect(isPoSpendCountable({ status: 'DRAFT', workflow_status: 'REQUESTED' })).toBe(true);
  });

  it('PO ditolak tidak dihitung "pending" walau status SENT (kesehatan sistem)', () => {
    expect(isPoAwaitingWork(closedRejected)).toBe(false);
    expect(isPoAwaitingWork({ status: 'SENT', workflow_status: 'IN_ORDER' })).toBe(true);
    expect(isPoAwaitingWork({ status: 'DRAFT', workflow_status: 'REQUESTED' })).toBe(true);
    expect(normalizePoWorkflow(closedRejected)).toBe('CLOSED_REJECTED');
  });

  it('pembaca status PO memakai helper tunggal, bukan kolom status mentah', () => {
    expect(read('../maintenanceService.js')).toContain('invoices.filter(isPoAwaitingWork)');
    expect(read('../api.js')).toContain('data.filter(isPoSpendCountable)');
    expect(read('../../pages/shared/Dashboard.jsx')).toContain('monthlyPos.filter(isPoSpendCountable)');
    expect(read('../../pages/shared/Purchasing.jsx')).toContain('normalizePoWorkflow(po)');
  });

  it('migrasi: PO REJECTED/CLOSED_REJECTED tidak bisa menjadi RECEIVED lewat jalur mana pun', () => {
    expect(migration).toContain('guard_rejected_po_not_received_v20');
    expect(migration).toMatch(/BEFORE UPDATE OF status ON public\.invoices/);
    expect(migration).toContain("NEW.status::text = 'RECEIVED'");
    expect(migration).toContain("OLD.status::text IS DISTINCT FROM 'RECEIVED'");
    expect(migration).toContain("IN ('REJECTED', 'CLOSED_REJECTED')");
    expect(migration).toContain("ERRCODE = '23514'");
  });

  it('migrasi: RPC terima lama tidak lagi dapat dipanggil anon', () => {
    expect(migration).toMatch(/REVOKE EXECUTE ON FUNCTION public\.receive_invoice_atomic\(bigint, uuid, uuid\) FROM PUBLIC, anon/);
    expect(migration).toMatch(/REVOKE EXECUTE ON FUNCTION public\.receive_invoice_atomic\(uuid, uuid, uuid\) FROM PUBLIC, anon/);
    expect(migration).toMatch(/GRANT EXECUTE ON FUNCTION public\.receive_invoice_atomic\(bigint, uuid, uuid\) TO authenticated/);
  });
});

describe('O-a: Stock Ledger menampilkan WAC dan lokasi sesuai role', () => {
  const mat5790 = { id: 5790, price: 17, new_price: 17 };
  const costRows = [
    { material_id: 5790, location: 'CENTRAL', average_unit_cost: '9.0000' },
    { material_id: 5790, location: 'RESTO', average_unit_cost: 0 },
    { material_id: 11, location: 'RESTO', average_unit_cost: 25 },
    { material_id: null, location: 'RESTO', average_unit_cost: 5 },
  ];

  it('role Central membuka lokasi Central; role lain membuka Resto', () => {
    expect(defaultStockLocationForRole('Central')).toBe('CENTRAL');
    expect(defaultStockLocationForRole(' central ')).toBe('CENTRAL');
    for (const role of ['Owner', 'Bar', 'Purchasing', 'Head Bar', '', undefined]) {
      expect(defaultStockLocationForRole(role)).toBe('RESTO');
    }
  });

  it('peta WAC mengabaikan WAC 0 dan baris tanpa material atau lokasi', () => {
    expect(buildLocationCostMap(costRows)).toEqual({ 5790: { CENTRAL: 9 }, 11: { RESTO: 25 } });
    expect(buildLocationCostMap(null)).toEqual({});
  });

  it('harga terakhir Rp17 dan WAC Rp9 tampil berdampingan di lokasi Central (MAT-5790)', () => {
    const map = buildLocationCostMap(costRows);
    expect(ledgerPriceView(mat5790, map, 'CENTRAL')).toEqual({ last: 17, wac: 9 });
  });

  it('tanpa WAC di lokasi itu atau di tampilan ALL, WAC kosong dan harga terakhir tetap tampil', () => {
    const map = buildLocationCostMap(costRows);
    expect(ledgerPriceView(mat5790, map, 'RESTO')).toEqual({ last: 17, wac: null });
    expect(ledgerPriceView(mat5790, map, 'ALL')).toEqual({ last: 17, wac: null });
    expect(ledgerPriceView({ id: 1, price: 5, new_price: 0 }, {}, 'RESTO')).toEqual({ last: 5, wac: null });
  });

  it('PO Central hanya menampilkan stok Central; PO Resto menampilkan Resto dan Central', () => {
    const bsdRow = { qty_resto: 7, qty_central: 0, min_stock: 5 };
    expect(poStockView(bsdRow, 'CENTRAL')).toEqual({ resto: null, central: 0, total: 0, min: 5 });
    expect(poStockView(bsdRow, 'RESTO')).toEqual({ resto: 7, central: 0, total: 7, min: 5 });
    expect(poStockView(null, 'CENTRAL')).toBeNull();
  });

  it('getCentralMaterialStock memanggil RPC Central dan mengosongkan Resto', async () => {
    rpc.mockResolvedValue({ data: [{ id: 5790, name: 'QA', qty_central: 3, min_stock: 5 }], error: null });
    const rows = await api.getCentralMaterialStock();
    expect(rpc).toHaveBeenCalledWith('list_central_material_stock_v20');
    expect(rows).toEqual([{ id: 5790, name: 'QA', qty_central: 3, min_stock: 5, qty_resto: 0 }]);
  });

  it('getCentralMaterialStock melempar galat yang jelas bila RPC ditolak', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'permission denied' } });
    await expect(api.getCentralMaterialStock()).rejects.toThrow('Gagal memuat stok Central: permission denied');
  });

  it('migrasi: RPC stok Central hanya untuk purchasing/central/owner, tanpa anon', () => {
    expect(migration).toContain('list_central_material_stock_v20');
    expect(migration).toContain("public.internal_actor_role() IN ('purchasing', 'central', 'owner')");
    expect(migration).toContain('public.active_central_warehouse_v16(public.bv2_auth_tenant_id())');
    expect(migration).toMatch(/SET search_path TO ''/);
    expect(migration).toMatch(/REVOKE ALL ON FUNCTION public\.list_central_material_stock_v20\(\) FROM PUBLIC, anon/);
    expect(migration).toMatch(/GRANT EXECUTE ON FUNCTION public\.list_central_material_stock_v20\(\) TO authenticated/);
  });

  it('UI: Stock Ledger dan panel Proses PO memakai helper, bukan stok cabang aktif untuk PO Central', () => {
    const ledger = read('../../pages/shared/StockLedger.jsx');
    expect(ledger).toContain('defaultStockLocationForRole(profile?.role)');
    expect(ledger).toContain('data-testid="ledger-wac"');
    const invoicing = read('../../pages/shared/Invoicing.jsx');
    expect(invoicing).toContain('stock={reviewPoIsCentral ? centralStock : stock}');
    expect(read('../../components/procurement/PoPurchasingProcessModal.jsx')).toContain('poStockView(mat, location)');
  });
});

describe('rollback 20 Des', () => {
  it('menghapus trigger dan RPC baru lalu memulihkan hak EXECUTE lama', () => {
    expect(rollback).toContain('DROP TRIGGER IF EXISTS guard_rejected_po_not_received_v20 ON public.invoices');
    expect(rollback).toContain('DROP FUNCTION IF EXISTS public.guard_rejected_po_not_received_v20()');
    expect(rollback).toContain('DROP FUNCTION IF EXISTS public.list_central_material_stock_v20()');
    expect(rollback).toMatch(/GRANT EXECUTE ON FUNCTION public\.receive_invoice_atomic\(bigint, uuid, uuid\) TO PUBLIC, anon, authenticated/);
  });
});
