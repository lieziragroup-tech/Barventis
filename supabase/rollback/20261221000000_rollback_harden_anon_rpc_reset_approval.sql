-- Rollback untuk 20261221000000_harden_anon_rpc_reset_approval.sql
-- Mengembalikan tiga fungsi ke tubuh sebelumnya dan hak EXECUTE anon/PUBLIC seperti sebelum hardening.
-- PERINGATAN: rollback ini membuka kembali celah S-1 (anon dapat memanggil factory_reset_atomic dan
-- RPC penulis lain; Owner dapat menyetujui reset sendiri). Pakai hanya bila hardening merusak alur
-- yang terbukti dipakai klien.

BEGIN;

CREATE OR REPLACE FUNCTION public.approve_tenant_reset(p_request_id uuid, p_approve boolean, p_rejection_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_req public.tenant_reset_requests%ROWTYPE;
BEGIN
  IF NOT (public.bv2_is_superadmin() OR public.bv2_is_admin()) THEN
    RAISE EXCEPTION 'AUTH: Tidak memiliki izin untuk memproses permintaan reset.';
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

CREATE OR REPLACE FUNCTION public.request_tenant_reset(p_tenant_id uuid, p_reset_pos boolean DEFAULT false, p_reset_stock_history boolean DEFAULT false, p_reset_purchasing boolean DEFAULT false, p_reset_recipes boolean DEFAULT false, p_reset_materials boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_req_id uuid;
BEGIN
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

CREATE OR REPLACE FUNCTION public.cancel_tenant_reset_request(p_request_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  DELETE FROM public.tenant_reset_requests
  WHERE id = p_request_id
    AND (tenant_id = public.bv2_auth_tenant_id() OR public.bv2_is_superadmin());
  RETURN true;
END;
$function$;

DO $rollback$
DECLARE
  r record;
BEGIN
  -- approve_tenant_reset tidak pernah terbuka untuk anon sebelum hardening, jadi tidak ikut dibuka.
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
        'restore_tenant_backup_atomic',
        'factory_reset_atomic'
      ])
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO PUBLIC, anon, authenticated', r.sig);
  END LOOP;
END
$rollback$;

COMMIT;
