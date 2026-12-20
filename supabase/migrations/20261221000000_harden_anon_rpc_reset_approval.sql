-- 21 Des 2026 - S-1: hardening hak akses RPC (temuan saat menyusun QA Superadmin).
--
-- Temuan pada database live (diverifikasi dari pg_proc, tanpa menjalankan fungsinya):
--   1. factory_reset_atomic(p_tenant_id, ...) SECURITY DEFINER tanpa pemeriksaan identitas dan
--      EXECUTE-nya terbuka untuk anon. Anon key tertanam di bundle frontend, jadi siapa pun yang
--      tahu UUID tenant dapat menghapus transaksi, PO, opname, dan data POS tenant itu.
--      Fungsi ini tidak dipanggil klien maupun approve_tenant_reset.
--   2. request_tenant_reset tidak memeriksa pemanggil: anon/role apa pun dapat membuat permintaan
--      reset PENDING untuk tenant mana pun.
--   3. approve_tenant_reset memeriksa bv2_is_superadmin() OR bv2_is_admin(). bv2_is_admin() juga
--      benar untuk Owner, sehingga Owner dapat menyetujui permintaan resetnya sendiri lewat RPC
--      dan melewati gerbang persetujuan Superadmin yang hanya ada di UI.
--   4. Belasan RPC penulis lama (bulk_pos_sync yang menghapus transaksi POS, approve_stock_opname,
--      approve_inter_branch_transfer, atomic_record_*, bv_upsert_*, clone_branch_data, ...) dapat
--      dipanggil anon dan memercayai p_tenant_id dari parameter.
--
-- Perbaikan di sini sengaja minimal dan tidak mengubah alur yang dipakai klien (semua pemanggilan
-- klien berjalan sebagai authenticated):
--   a. Cabut EXECUTE dari PUBLIC dan anon pada RPC penulis di bawah, beri EXECUTE ke authenticated.
--   b. factory_reset_atomic: cabut juga dari authenticated (tidak dipakai).
--   c. request_tenant_reset / cancel_tenant_reset_request: hanya Owner tenant itu atau Superadmin.
--   d. approve_tenant_reset: hanya Superadmin.
--
-- Sisa risiko (S-2, belum diperbaiki di sini): RPC lama yang memercayai p_tenant_id tetap dapat
-- dipanggil user authenticated tenant lain. Perlu cek tenant per fungsi pada rilis berikutnya.
--
-- Tidak mengubah data. Rollback: supabase/rollback/20261221000000_rollback_harden_anon_rpc_reset_approval.sql

BEGIN;

-- (d) approve_tenant_reset: hanya Superadmin
CREATE OR REPLACE FUNCTION public.approve_tenant_reset(p_request_id uuid, p_approve boolean, p_rejection_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_req public.tenant_reset_requests%ROWTYPE;
BEGIN
  IF NOT public.bv2_is_superadmin() THEN
    RAISE EXCEPTION 'AUTH: Hanya Super Admin yang dapat memproses permintaan reset.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_req FROM public.tenant_reset_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Permintaan reset tidak ditemukan.';
  END IF;

  IF NOT COALESCE(p_approve, false) THEN
    UPDATE public.tenant_reset_requests
    SET status = 'REJECTED'::public.reset_request_status,
        approved_by = auth.uid(),
        approved_at = now(),
        notes = p_rejection_reason,
        updated_at = now()
    WHERE id = p_request_id;
    RETURN jsonb_build_object('id', p_request_id, 'status', 'REJECTED');
  END IF;

  IF COALESCE(v_req.reset_pos, false) THEN
    DELETE FROM public.pos_transaction_items WHERE tenant_id = v_req.tenant_id;
    DELETE FROM public.pos_transactions WHERE tenant_id = v_req.tenant_id;
    DELETE FROM public.pos_order_items WHERE order_id IN (SELECT id FROM public.pos_orders WHERE tenant_id = v_req.tenant_id);
    DELETE FROM public.pos_orders WHERE tenant_id = v_req.tenant_id;
    DELETE FROM public.pos_daily_aggregates WHERE tenant_id = v_req.tenant_id;
    DELETE FROM public.pos_upload_logs WHERE tenant_id = v_req.tenant_id;
  END IF;

  IF COALESCE(v_req.reset_stock_history, false) THEN
    DELETE FROM public.daily_inventory_items WHERE tenant_id = v_req.tenant_id;
    DELETE FROM public.daily_inventories WHERE tenant_id = v_req.tenant_id;
    DELETE FROM public.transactions WHERE tenant_id = v_req.tenant_id;
    DELETE FROM public.stock_opname_items WHERE tenant_id = v_req.tenant_id;
    DELETE FROM public.stock_opnames WHERE tenant_id = v_req.tenant_id;
    DELETE FROM public.waste_logs WHERE tenant_id = v_req.tenant_id;
  END IF;

  IF COALESCE(v_req.reset_purchasing, false) THEN
    DELETE FROM public.purchase_entries WHERE tenant_id = v_req.tenant_id;
    DELETE FROM public.invoice_items WHERE tenant_id = v_req.tenant_id;
    DELETE FROM public.invoices WHERE tenant_id = v_req.tenant_id;
  END IF;

  IF COALESCE(v_req.reset_recipes, false) THEN
    DELETE FROM public.recipe_ingredients WHERE tenant_id = v_req.tenant_id;
    DELETE FROM public.recipes WHERE tenant_id = v_req.tenant_id;
  END IF;

  IF COALESCE(v_req.reset_materials, false) THEN
    DELETE FROM public.materials WHERE tenant_id = v_req.tenant_id;
  END IF;

  UPDATE public.tenant_reset_requests
  SET status = 'COMPLETED'::public.reset_request_status,
      approved_by = auth.uid(),
      approved_at = now(),
      updated_at = now()
  WHERE id = p_request_id;

  RETURN jsonb_build_object('id', p_request_id, 'status', 'COMPLETED');
END;
$function$;

-- (c) request_tenant_reset: hanya Owner tenant itu atau Superadmin
CREATE OR REPLACE FUNCTION public.request_tenant_reset(p_tenant_id uuid, p_reset_pos boolean DEFAULT false, p_reset_stock_history boolean DEFAULT false, p_reset_purchasing boolean DEFAULT false, p_reset_recipes boolean DEFAULT false, p_reset_materials boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_req_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'AUTH: Login diperlukan.' USING ERRCODE = '42501';
  END IF;
  IF NOT (
    public.bv2_is_superadmin()
    OR (p_tenant_id IS NOT NULL
        AND public.internal_actor_role() = 'owner'
        AND p_tenant_id = public.bv2_auth_tenant_id())
  ) THEN
    RAISE EXCEPTION 'AUTH: Hanya Owner tenant ini yang dapat mengajukan reset data.' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.tenant_reset_requests (
    tenant_id, requested_by, status,
    reset_pos, reset_stock_history, reset_purchasing, reset_recipes, reset_materials,
    created_at
  ) VALUES (
    p_tenant_id, auth.uid(), 'PENDING'::public.reset_request_status,
    COALESCE(p_reset_pos, false),
    COALESCE(p_reset_stock_history, false),
    COALESCE(p_reset_purchasing, false),
    COALESCE(p_reset_recipes, false),
    COALESCE(p_reset_materials, false),
    now()
  ) RETURNING id INTO v_req_id;

  RETURN jsonb_build_object('id', v_req_id, 'status', 'PENDING');
END;
$function$;

-- (c) cancel_tenant_reset_request: hanya Owner tenant itu atau Superadmin
CREATE OR REPLACE FUNCTION public.cancel_tenant_reset_request(p_request_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  DELETE FROM public.tenant_reset_requests
  WHERE id = p_request_id
    AND (
      public.bv2_is_superadmin()
      OR (public.internal_actor_role() = 'owner' AND tenant_id = public.bv2_auth_tenant_id())
    );
  RETURN true;
END;
$function$;

-- (a) cabut anon/PUBLIC pada RPC penulis, beri authenticated (semua overload)
DO $hardening$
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
        'delete_tenant_permanently',
        'request_tenant_reset',
        'cancel_tenant_reset_request',
        'approve_tenant_reset',
        'bulk_pos_sync',
        'approve_stock_opname',
        'approve_inter_branch_transfer',
        'atomic_record_olah_bahan',
        'atomic_record_purchase',
        'atomic_record_purchase_location_wac_v4',
        'atomic_record_waste',
        'atomic_split_material_zero_waste_v18',
        'atomic_transfer_stock_location_wac_v4',
        'batch_deduct_stock_atomic',
        'bv_upsert_material_v13',
        'bv_upsert_supplier_v13',
        'clone_branch_data',
        'process_pos_sync_atomic',
        'sync_pos_batch_atomic',
        'reopen_daily_inventory_session_v4',
        'restore_tenant_backup_atomic'
      ])
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.sig);
  END LOOP;

  -- (b) factory_reset_atomic tidak dipakai siapa pun dan tanpa cek identitas: tutup untuk klien.
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind = 'f' AND p.proname = 'factory_reset_atomic'
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
  END LOOP;
END
$hardening$;

COMMIT;
