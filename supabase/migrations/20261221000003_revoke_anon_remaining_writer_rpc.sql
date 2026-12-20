-- 21 Des 2026 - S-1b: sisa RPC penulis yang masih dapat dipanggil anon.
--
-- 20261221000000 mencabut EXECUTE anon dari 21 RPC penulis, tetapi pemindaian pg_proc setelah
-- penjaga tenant (20261221000002) menunjukkan 17 RPC lain yang menerima p_tenant_id masih
-- executable oleh anon (daftar di bawah). Anon key tertanam di bundle frontend, jadi siapa pun
-- dapat memanggilnya tanpa login. Beberapa memeriksa identitas lewat auth.uid() (anon = NULL
-- sehingga umumnya menolak), tetapi tidak ada alasan membiarkan pintu terbuka: klien hanya
-- memanggilnya setelah login (role authenticated); server.ts tidak memakai RPC.
--
-- Tidak disentuh: fungsi trigger, fungsi bantu yang dipakai policy RLS (current_tenant_id,
-- "current_role", staff_account_is_available_v19, assert_staff_account_active_v19), RPC pra-login
-- (inspect_managed_staff_invite_v19, get_available_seed_files, is_period_locked), dan
-- register_new_tenant_with_profile (alur pendaftaran).
--
-- Tidak mengubah data. Rollback: supabase/rollback/20261221000003_rollback_revoke_anon_remaining_writer_rpc.sql

BEGIN;

DO $revoke$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND p.proname = ANY (ARRAY[
        'atomic_cancel_purchase_v3',
        'atomic_record_production_run_v3',
        'atomic_record_purchase_location_wac',
        'atomic_record_waste_v2',
        'atomic_save_daily_inventory_v3',
        'atomic_save_daily_inventory_v4',
        'atomic_save_production_recipe_v3',
        'atomic_transfer_stock_location_wac',
        'deduct_stock_atomic',
        'reopen_daily_inventory_session_v3',
        'save_daily_inventory_broken_counts_v7',
        'save_daily_inventory_manual_in_v5',
        'save_daily_inventory_manual_in_v6',
        'sync_central_opname_unlisted_to_resto_v9',
        'daily_inventory_opening_v4',
        'generate_invoice_number',
        'legacy_material_stock_unit_cost_v3'
      ])
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.sig);
  END LOOP;
END
$revoke$;

COMMIT;
