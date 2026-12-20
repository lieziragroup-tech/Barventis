import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getSidebarGroupsForRole } from '../../config/sidebarMenuConfig';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');

const migration = read('supabase/migrations/20261221000000_harden_anon_rpc_reset_approval.sql');
const rollback = read('supabase/rollback/20261221000000_rollback_harden_anon_rpc_reset_approval.sql');
const integrity = read('supabase/migrations/20261221000001_harden_reset_request_integrity.sql');
const integrityRollback = read('supabase/rollback/20261221000001_rollback_harden_reset_request_integrity.sql');
const tenantBoundary = read('supabase/migrations/20261221000002_enforce_tenant_boundary_legacy_rpc.sql');
const tenantBoundaryRollback = read('supabase/rollback/20261221000002_rollback_enforce_tenant_boundary_legacy_rpc.sql');
const revokeRemaining = read('supabase/migrations/20261221000003_revoke_anon_remaining_writer_rpc.sql');
const revokeRemainingRollback = read('supabase/rollback/20261221000003_rollback_revoke_anon_remaining_writer_rpc.sql');

const walk = (dir) => readdirSync(dir).flatMap((name) => {
  const full = join(dir, name);
  if (statSync(full).isDirectory()) return name === '__tests__' ? [] : walk(full);
  return /\.(jsx?|tsx?)$/.test(name) ? [full] : [];
});

describe('F-8: konfirmasi ketik-nama dan alasan penolakan tidak boleh berupa string tetap', () => {
  it('tidak ada konstanta string yang menggantikan window.prompt di src', () => {
    // Pola regresi v6.0: const x = '...'; lalu if (x === null) return;
    const pattern = /const (\w+) = '[^'\n]*';\s*\n\s*if \(\1 === null\)/;
    const offenders = walk(resolve(root, 'src')).filter((file) => pattern.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('SuperAdminPanel meminta nama diketik lewat promptAction untuk hapus tenant dan setujui reset', () => {
    const src = read('src/pages/superadmin/SuperAdminPanel.jsx');
    expect(src).not.toContain('Revisi sesuai catatan review');
    expect(src).toMatch(/import \{ confirmAction, promptAction \} from '..\/..\/utils\/confirmDialog'/);
    const deleteBlock = src.slice(src.indexOf('const handleDeleteTenant'), src.indexOf('const handleGenerateInvite'));
    expect(deleteBlock).toContain('await promptAction(');
    expect(deleteBlock).toContain('expected: tenant.name');
    const approveBlock = src.slice(src.indexOf('const handleApproveReset'), src.indexOf('const handleRejectReset'));
    expect(approveBlock).toContain('await promptAction(');
    expect(approveBlock).toContain('expected: String(tenantLabel)');
  });

  it('StockAdjustments meminta alasan penolakan dan mewajibkannya', () => {
    const src = read('src/pages/shared/StockAdjustments.jsx');
    expect(src).not.toContain('Revisi sesuai catatan review');
    const block = src.slice(src.indexOf('const handleReject'), src.indexOf('const statusBadge'));
    expect(block).toContain('await promptAction(');
    expect(block).toContain('required: true');
  });
});

describe('S-1: hardening hak akses RPC (20261221000000)', () => {
  it('approve_tenant_reset hanya untuk Superadmin, tidak lagi lewat bv2_is_admin()', () => {
    const body = migration.slice(migration.indexOf('FUNCTION public.approve_tenant_reset'), migration.indexOf('FUNCTION public.request_tenant_reset'));
    expect(body).toContain('IF NOT public.bv2_is_superadmin() THEN');
    expect(body).not.toContain('bv2_is_admin');
  });

  it('request_tenant_reset mewajibkan login dan Owner tenant itu atau Superadmin', () => {
    const body = migration.slice(migration.indexOf('FUNCTION public.request_tenant_reset'), migration.indexOf('FUNCTION public.cancel_tenant_reset_request'));
    expect(body).toContain('auth.uid() IS NULL');
    expect(body).toContain('public.bv2_is_superadmin()');
    expect(body).toContain("public.internal_actor_role() = 'owner'");
    expect(body).toContain('p_tenant_id = public.bv2_auth_tenant_id()');
  });

  it('cancel_tenant_reset_request tidak lagi dapat dipakai role non-Owner satu tenant', () => {
    const body = migration.slice(migration.indexOf('FUNCTION public.cancel_tenant_reset_request'), migration.indexOf('DO $hardening$'));
    expect(body).toContain("public.internal_actor_role() = 'owner'");
    expect(body).toContain('public.bv2_is_superadmin()');
  });

  it('mencabut PUBLIC dan anon dari RPC penulis, beri authenticated', () => {
    expect(migration).toContain('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon');
    expect(migration).toContain('GRANT EXECUTE ON FUNCTION %s TO authenticated');
    for (const name of [
      'delete_tenant_permanently', 'request_tenant_reset', 'cancel_tenant_reset_request', 'bulk_pos_sync',
      'approve_stock_opname', 'approve_inter_branch_transfer', 'atomic_record_purchase', 'atomic_record_waste',
      'bv_upsert_material_v13', 'bv_upsert_supplier_v13', 'clone_branch_data', 'process_pos_sync_atomic',
    ]) {
      expect(migration).toContain(`'${name}'`);
    }
  });

  it('factory_reset_atomic ditutup juga untuk authenticated karena tanpa cek identitas', () => {
    expect(migration).toContain('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated');
    expect(migration).toContain("p.proname = 'factory_reset_atomic'");
  });

  it('RPC pra-login tidak ikut dicabut dari anon', () => {
    for (const name of ['inspect_managed_staff_invite_v19', 'get_available_seed_files', 'is_period_locked']) {
      expect(migration).not.toContain(`'${name}'`);
    }
  });

  it('rollback mengembalikan ketiga fungsi lama dan membuka kembali hak yang dicabut', () => {
    expect(rollback).toContain('public.bv2_is_superadmin() OR public.bv2_is_admin()');
    expect(rollback).toContain('GRANT EXECUTE ON FUNCTION %s TO PUBLIC, anon, authenticated');
    expect(rollback).toContain("'factory_reset_atomic'");
    expect(rollback).not.toContain("'approve_tenant_reset',"); // dulu tidak terbuka untuk anon
  });
});

describe('S-3: integritas permintaan reset (20261221000001)', () => {
  it('menghapus kedua policy INSERT langsung ke tenant_reset_requests', () => {
    expect(integrity).toContain('DROP POLICY IF EXISTS "Users can insert tenant reset requests for their tenant" ON public.tenant_reset_requests');
    expect(integrity).toContain('DROP POLICY IF EXISTS tenant_insert ON public.tenant_reset_requests');
    expect(integrity).not.toMatch(/CREATE POLICY/);
  });

  it('approve_tenant_reset hanya memproses PENDING, baik setuju maupun tolak, sebelum menghapus apa pun', () => {
    const pendingCheck = integrity.indexOf("v_req.status IS DISTINCT FROM 'PENDING'::public.reset_request_status");
    expect(pendingCheck).toBeGreaterThan(-1);
    expect(pendingCheck).toBeLessThan(integrity.indexOf("IF NOT COALESCE(p_approve, false) THEN"));
    expect(pendingCheck).toBeLessThan(integrity.indexOf('DELETE FROM'));
    expect(integrity).toContain('IF NOT public.bv2_is_superadmin() THEN');
  });

  it('klien tidak pernah INSERT langsung ke tenant_reset_requests (hanya SELECT dan RPC)', () => {
    const api = read('src/services/api.js');
    expect(api).not.toMatch(/from\('tenant_reset_requests'\)\s*\.insert/);
    expect(api).toContain("rpc('request_tenant_reset'");
  });

  it('rollback memulihkan policy lama dan fungsi tanpa cek status', () => {
    expect(integrityRollback).toContain('CREATE POLICY tenant_insert ON public.tenant_reset_requests');
    expect(integrityRollback).toContain('CREATE POLICY "Users can insert tenant reset requests for their tenant"');
    expect(integrityRollback).not.toContain('sudah diproses');
  });
});

describe('S-2: batas tenant pada RPC lama (20261221000002)', () => {
  const guardedList = tenantBoundary.slice(tenantBoundary.indexOf('v_sigs text[]'), tenantBoundary.indexOf('v_owner_only text[]'));

  it('penjaga dipanggil dari DECLARE agar tidak tertelan blok EXCEPTION WHEN OTHERS milik fungsi', () => {
    expect(tenantBoundary).toContain('bv_guard_s2 boolean := public.bv_assert_tenant_scope_v21(p_tenant_id, %s)');
    expect(tenantBoundary).toContain("v_head[1] !~ '\\n[ \\t]*DECLARE");
  });

  it('fungsi pembantu menolak tenant lain dengan 42501, mengecualikan Superadmin dan pemanggil tanpa uid', () => {
    const helper = tenantBoundary.slice(tenantBoundary.indexOf('FUNCTION public.bv_assert_tenant_scope_v21'), tenantBoundary.indexOf('REVOKE EXECUTE'));
    expect(helper).toContain('IF auth.uid() IS NULL THEN');
    expect(helper).toContain('public.bv2_is_superadmin()');
    expect(helper).toContain('p_tenant_id IS DISTINCT FROM public.bv2_auth_tenant_id()');
    expect(helper).toContain("USING ERRCODE = '42501'");
    expect(tenantBoundary).toContain('REVOKE EXECUTE ON FUNCTION public.bv_assert_tenant_scope_v21(uuid, boolean) FROM PUBLIC, anon');
  });

  it('menjaga fungsi yang menghapus atau menulis data lintas tenant', () => {
    for (const name of [
      'bulk_pos_sync', 'clone_branch_data', 'delete_branch_cascade_v16', 'atomic_deduct_fefo', 'atomic_record_olah_bahan',
      'atomic_record_purchase', 'atomic_record_waste', 'atomic_split_material_zero_waste_v18',
      'atomic_transfer_stock_location_wac_v4', 'bv_upsert_material_v13', 'bv_upsert_supplier_v13',
      'process_pos_sync_atomic', 'receive_invoice_atomic',
    ]) {
      expect(guardedList).toContain(`public.${name}(`);
    }
  });

  it('hapus cabang dan salin data cabang hanya untuk Owner/admin atau Superadmin', () => {
    const ownerOnly = tenantBoundary.slice(tenantBoundary.indexOf('v_owner_only text[]'), tenantBoundary.indexOf('v_sig text;'));
    expect(ownerOnly).toContain('public.clone_branch_data(');
    expect(ownerOnly).toContain('public.delete_branch_cascade_v16(');
    expect(ownerOnly).not.toContain('bulk_pos_sync');
    expect(tenantBoundary).toContain('public.bv2_is_admin()');
  });

  it('get_owner_multi_branch_summary tidak disentuh karena sudah punya gerbang Owner sendiri', () => {
    expect(guardedList).not.toContain('get_owner_multi_branch_summary');
  });

  it('rollback mencabut sisipan lewat penanda lalu menghapus fungsi pembantu', () => {
    expect(tenantBoundaryRollback).toContain('bv-guard-s2:begin.*?-- bv-guard-s2:end');
    expect(tenantBoundaryRollback).toContain('DROP FUNCTION IF EXISTS public.bv_assert_tenant_scope_v21(uuid, boolean)');
  });
});

describe('S-1b: sisa RPC penulis tidak lagi terbuka untuk anon (20261221000003)', () => {
  it('mencabut PUBLIC dan anon, memberi authenticated', () => {
    expect(revokeRemaining).toContain('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon');
    expect(revokeRemaining).toContain('GRANT EXECUTE ON FUNCTION %s TO authenticated');
    for (const name of [
      'atomic_cancel_purchase_v3', 'atomic_save_daily_inventory_v4', 'atomic_transfer_stock_location_wac',
      'deduct_stock_atomic', 'reopen_daily_inventory_session_v3', 'save_daily_inventory_manual_in_v6',
      'sync_central_opname_unlisted_to_resto_v9', 'generate_invoice_number',
    ]) {
      expect(revokeRemaining).toContain(`'${name}'`);
    }
  });

  it('tidak menyentuh RPC pra-login, fungsi bantu RLS, maupun pendaftaran tenant', () => {
    for (const name of [
      'inspect_managed_staff_invite_v19', 'get_available_seed_files', 'is_period_locked', 'register_new_tenant_with_profile',
      'get_my_tenant_id', 'is_super_admin', 'internal_actor_role', 'current_tenant_id',
    ]) {
      expect(revokeRemaining).not.toContain(`'${name}'`);
    }
  });

  it('rollback membuka kembali daftar yang sama', () => {
    const names = (sql) => [...sql.matchAll(/^\s+'([a-z0-9_]+)',?$/gm)].map((m) => m[1]).sort();
    expect(names(revokeRemainingRollback)).toEqual(names(revokeRemaining));
    expect(revokeRemainingRollback).toContain('GRANT EXECUTE ON FUNCTION %s TO PUBLIC, anon, authenticated');
  });
});

describe('F-9: seluruh menu Superadmin punya route dan bisa dijangkau dari sidebar', () => {
  const superadminItems = getSidebarGroupsForRole({ role: 'Super Admin', isSuperAdmin: true, isTenant: false })
    .flatMap((group) => group.items);

  it('sidebar Superadmin memuat tenant, persetujuan reset, log audit, dan template POS', () => {
    expect(superadminItems.map((item) => item.to)).toEqual([
      '/superadmin',
      '/superadmin/reset-approvals',
      '/superadmin/logs',
      '/superadmin/templates',
    ]);
  });

  it('setiap tautan sidebar Superadmin punya <Route> di App.jsx (tanpa jatuh ke catch-all)', () => {
    const app = read('src/App.jsx');
    const block = app.slice(app.indexOf('{/* SUPER ADMIN */}'), app.indexOf('{/* TENANT DASHBOARD'));
    expect(block).toContain("ProtectedRoute allowedRoles={['Super Admin']}");
    for (const item of superadminItems) {
      const segment = item.to.replace('/superadmin', '').replace(/^\//, '');
      if (segment) {
        expect(block).toContain(`path="${segment}"`);
        expect(block).toContain(`tab="${segment}"`);
      } else {
        expect(block).toContain('<Route index');
      }
    }
  });

  it('tautan notifikasi reset di AppLayout menuju route yang ada', () => {
    const layout = read('src/components/AppLayout.jsx');
    expect(layout).toContain("navigate('/superadmin/reset-approvals')");
    expect(superadminItems.map((item) => item.to)).toContain('/superadmin/reset-approvals');
  });

  it('role tenant tidak mendapat menu Superadmin', () => {
    const owner = getSidebarGroupsForRole({ role: 'Owner', isSuperAdmin: false, isTenant: true }).flatMap((g) => g.items);
    expect(owner.some((item) => String(item.to).startsWith('/superadmin'))).toBe(false);
  });
});

describe('F-10: hasil persetujuan reset memakai kontrak RPC yang berlaku di database', () => {
  it('COMPLETED dari approve_tenant_reset dianggap sukses (bukan "GAGAL ... unknown error")', async () => {
    const { describeResetOutcome } = await import('../../pages/superadmin/resetOutcome.js');
    const outcome = describeResetOutcome({ id: 'x', status: 'COMPLETED' }, 'QA FIXTURE');
    expect(outcome.ok).toBe(true);
    expect(outcome.message).toBe('Reset untuk "QA FIXTURE" berhasil dieksekusi.');
    expect(outcome.message).not.toContain('tidak ada baris');
  });

  it('kontrak lama executed + hitungan baris tetap didukung', async () => {
    const { describeResetOutcome } = await import('../../pages/superadmin/resetOutcome.js');
    expect(describeResetOutcome({ status: 'executed', result: { transactions: 3, invoices: 0 } }, 'A').message)
      .toBe('Reset untuk "A" berhasil dieksekusi. Baris terhapus — transactions: 3.');
    expect(describeResetOutcome({ status: 'executed', result: { transactions: 0 } }, 'A').message)
      .toContain('tidak ada baris yang terhapus');
  });

  it('status lain atau kosong dilaporkan gagal dengan alasan bila ada', async () => {
    const { describeResetOutcome } = await import('../../pages/superadmin/resetOutcome.js');
    expect(describeResetOutcome({ status: 'FAILED', error: 'fk violation' }, 'A')).toEqual({ ok: false, message: 'Reset untuk "A" GAGAL dieksekusi: fk violation' });
    expect(describeResetOutcome(null, 'A').ok).toBe(false);
  });

  it('badge status riwayat mengenali completed', () => {
    const src = read('src/pages/superadmin/SuperAdminPanel.jsx');
    expect(src).toContain("completed: { bg: colors.successGlow");
    expect(src).toContain('describeResetOutcome(result, tenantLabel)');
  });
});

describe('F-12: menu Head Bar tidak lagi menuju halaman Pengaturan yang buntu', () => {
  const headBarItems = (canAccessSettings) => getSidebarGroupsForRole({
    role: 'Bar', isHeadBarUser: true, isSuperAdmin: false, isTenant: true, canAccessSettings,
  }).flatMap((group) => group.items);

  it('Head Bar tanpa akses pengaturan tidak mendapat tautan ke tab config', () => {
    const items = headBarItems(false);
    expect(items.some((item) => String(item.to).includes('tab=config'))).toBe(false);
    expect(items.some((item) => item.label === 'Pengaturan')).toBe(false);
  });

  it('menu kerja Head Bar lainnya tetap lengkap (Stock Ledger, Opname, Cost Control, Berita Acara)', () => {
    const labels = headBarItems(false).map((item) => item.label);
    expect(labels).toEqual(expect.arrayContaining(['Dashboard', 'Daily Inventory', 'Stock Ledger', 'Stock Opname', 'Cost Control', 'Berita Acara']));
  });

  it('tautan Pengaturan tetap tampil bila aksesnya diberikan', () => {
    expect(headBarItems(true).some((item) => String(item.to).includes('tab=config'))).toBe(true);
  });
});
