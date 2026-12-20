-- 21 Des 2026 - S-2: batas tenant (dan peran Owner untuk aksi destruktif) pada RPC lama.
--
-- Temuan pada database live (diverifikasi dari pg_proc; fungsi destruktif diuji dengan simulasi
-- peran dalam transaksi yang dibatalkan, tanpa menyentuh data nyata):
--   * 17 fungsi SECURITY DEFINER yang menerima p_tenant_id tidak memeriksa siapa pemanggilnya.
--     Setelah S-1 (anon dicabut), user login tenant A masih dapat memanggilnya dengan tenant B,
--     dan SECURITY DEFINER melewati RLS: menulis stok/pembelian/limbah/POS tenant lain atau
--     menghapus data (bulk_pos_sync menghapus transaksi POS pada rentang tanggal).
--   * delete_branch_cascade_v16 (hapus seluruh data operasional satu cabang) dan clone_branch_data
--     dapat dipanggil role apa pun, termasuk Bar/Head Bar, padahal tabel branches sendiri hanya
--     mengizinkan INSERT/UPDATE/DELETE oleh admin (policy bv2_*).
--
-- Perbaikan tanpa mengubah logika bisnis: fungsi pembantu bv_assert_tenant_scope_v21 dipanggil
-- sebagai inisialisasi variabel di bagian DECLARE setiap fungsi. Penempatan di DECLARE disengaja:
-- galat dari sana tidak tertangkap blok EXCEPTION WHEN OTHERS milik fungsi (bulk_pos_sync dan
-- process_pos_sync_atomic punya blok seperti itu), jadi penolakan selalu keras dan terjadi
-- sebelum pernyataan pertama.
--   1. Pemanggil login hanya boleh memakai tenant miliknya, kecuali Superadmin.
--      Pemanggil tanpa auth.uid() (service_role/postgres/cron) tidak dihalangi; anon sudah tidak
--      punya EXECUTE sejak 20261221000000.
--   2. delete_branch_cascade_v16 dan clone_branch_data: hanya Owner/admin tenant itu atau Superadmin
--      (sama dengan policy tabel branches).
-- Sisipan dibatasi penanda "bv-guard-s2:begin/end" sehingga idempoten dan dapat dicabut rollback.
--
-- get_owner_multi_branch_summary tidak disentuh: sudah punya gerbang Owner-tenant sendiri.
-- Tidak mengubah data. Hak EXECUTE fungsi yang dipatch tidak berubah (CREATE OR REPLACE
-- mempertahankan ACL).
-- Rollback: supabase/rollback/20261221000002_rollback_enforce_tenant_boundary_legacy_rpc.sql

CREATE OR REPLACE FUNCTION public.bv_assert_tenant_scope_v21(p_tenant_id uuid, p_owner_only boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN true;
  END IF;
  IF COALESCE(public.bv2_is_superadmin(), false) THEN
    RETURN true;
  END IF;
  IF p_tenant_id IS DISTINCT FROM public.bv2_auth_tenant_id() THEN
    RAISE EXCEPTION 'AUTH: Tenant tidak sesuai dengan akun yang login.' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(p_owner_only, false) AND NOT COALESCE(public.bv2_is_admin(), false) THEN
    RAISE EXCEPTION 'AUTH: Aksi ini hanya untuk Owner tenant atau Super Admin.' USING ERRCODE = '42501';
  END IF;
  RETURN true;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.bv_assert_tenant_scope_v21(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bv_assert_tenant_scope_v21(uuid, boolean) TO authenticated;

DO $guard$
DECLARE
  v_sigs text[] := ARRAY[
    'public.bulk_pos_sync(uuid,uuid,jsonb,jsonb,date,date)',
    'public.clone_branch_data(uuid,uuid,uuid,boolean,boolean,boolean,bigint[],text)',
    'public.delete_branch_cascade_v16(uuid,uuid)',
    'public.atomic_deduct_fefo(uuid,bigint,numeric,text)',
    'public.atomic_record_olah_bahan(uuid,uuid,text,bigint,numeric,text,bigint,numeric,numeric,text)',
    'public.atomic_record_purchase(uuid,bigint,bigint,numeric,character varying,numeric,date,text,uuid,text,date)',
    'public.atomic_record_waste(uuid,bigint,numeric,text,text,date,text,uuid)',
    'public.atomic_record_waste(uuid,bigint,numeric,text,text,date,text,uuid,text)',
    'public.atomic_split_material_zero_waste_v18(uuid,uuid,bigint,numeric,jsonb,text,text)',
    'public.atomic_transfer_stock_location_wac_v4(uuid,bigint,numeric,text,text,date,text,text,uuid)',
    'public.bv_upsert_material_v13(uuid,uuid,character varying,character varying,character varying,bigint,character varying,character varying,bigint,numeric,numeric,numeric,numeric,numeric,boolean,boolean,boolean,boolean,character varying,character varying)',
    'public.bv_upsert_supplier_v13(uuid,uuid,character varying,character varying,text,character varying,numeric,numeric,integer,integer)',
    'public.daily_inventory_opening_v4(uuid,date,stock_location,bigint)',
    'public.generate_invoice_number(uuid,text)',
    'public.legacy_material_stock_unit_cost_v3(uuid,bigint)',
    'public.process_pos_sync_atomic(uuid,jsonb,uuid,character varying)',
    'public.receive_invoice_atomic(uuid,uuid,uuid)'
  ];
  v_owner_only text[] := ARRAY[
    'public.clone_branch_data(uuid,uuid,uuid,boolean,boolean,boolean,bigint[],text)',
    'public.delete_branch_cascade_v16(uuid,uuid)'
  ];
  v_sig text;
  v_oid oid;
  v_def text;
  v_new text;
  v_init text;
  v_head text[];
BEGIN
  FOREACH v_sig IN ARRAY v_sigs LOOP
    v_oid := to_regprocedure(v_sig);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION 'Fungsi % tidak ditemukan; migrasi dibatalkan.', v_sig;
    END IF;

    v_def := pg_get_functiondef(v_oid);
    IF position('bv-guard-s2:begin' IN v_def) > 0 THEN
      CONTINUE;
    END IF;

    v_init := format(
      E'  -- bv-guard-s2:begin\n  bv_guard_s2 boolean := public.bv_assert_tenant_scope_v21(p_tenant_id, %s);\n  -- bv-guard-s2:end\n',
      CASE WHEN v_sig = ANY (v_owner_only) THEN 'true' ELSE 'false' END
    );

    -- kepala fungsi sampai baris BEGIN pertama (badan fungsi); non-greedy
    v_head := regexp_match(v_def, '^(.*?)\n[ \t]*BEGIN[ \t]*\r?\n');
    IF v_head IS NULL THEN
      RAISE EXCEPTION 'Badan fungsi % tidak dikenali; migrasi dibatalkan.', v_sig;
    END IF;

    -- ke-17 fungsi di atas semuanya sudah punya bagian DECLARE; sisipkan sebagai deklarasi pertama
    -- (dievaluasi lebih dulu). Fungsi tanpa DECLARE tidak didukung agar tidak ada jalur tak teruji.
    IF v_head[1] !~ '\n[ \t]*DECLARE[ \t]*\r?\n' THEN
      RAISE EXCEPTION 'Fungsi % tidak punya bagian DECLARE; migrasi dibatalkan.', v_sig;
    END IF;
    v_new := regexp_replace(v_def, '(\n[ \t]*DECLARE[ \t]*\r?\n)', E'\\1' || v_init);

    IF v_new = v_def OR position('bv-guard-s2:begin' IN v_new) = 0 THEN
      RAISE EXCEPTION 'Penjaga gagal disisipkan ke %; migrasi dibatalkan.', v_sig;
    END IF;

    EXECUTE v_new;
  END LOOP;
END
$guard$;
