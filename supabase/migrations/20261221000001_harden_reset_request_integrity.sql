-- 21 Des 2026 - S-3: integritas permintaan reset tenant (temuan simulasi RLS per peran).
--
-- Temuan pada database live (simulasi peran dalam transaksi yang dibatalkan, tanpa residu):
--   1. Policy INSERT "Users can insert tenant reset requests for their tenant" dan "tenant_insert"
--      hanya memeriksa tenant_id. Bar, Head Bar, Purchasing, dan Central dapat menyisipkan baris
--      tenant_reset_requests langsung ke tabel, lengkap dengan flag reset_* dan status APPROVED,
--      sehingga melewati gerbang Owner di request_tenant_reset.
--   2. approve_tenant_reset tidak memeriksa status. Baris palsu itu, atau permintaan yang sudah
--      COMPLETED/REJECTED, dapat dieksekusi ulang oleh Superadmin dan menghapus data tenant.
--
-- Perbaikan:
--   a. Hapus kedua policy INSERT. Satu-satunya jalur membuat permintaan adalah RPC
--      request_tenant_reset (SECURITY DEFINER, hanya Owner tenant itu atau Superadmin).
--      Klien tidak pernah INSERT langsung (api.js hanya SELECT), jadi tidak ada alur yang putus.
--   b. approve_tenant_reset hanya memproses permintaan berstatus PENDING.
--
-- Tidak mengubah data. Rollback: supabase/rollback/20261221000001_rollback_harden_reset_request_integrity.sql

BEGIN;

DROP POLICY IF EXISTS "Users can insert tenant reset requests for their tenant" ON public.tenant_reset_requests;
DROP POLICY IF EXISTS tenant_insert ON public.tenant_reset_requests;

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

  IF v_req.status IS DISTINCT FROM 'PENDING'::public.reset_request_status THEN
    RAISE EXCEPTION 'Permintaan reset sudah diproses (status %).', v_req.status;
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

-- CREATE OR REPLACE mempertahankan hak EXECUTE dari migrasi 20261221000000; ditegaskan ulang.
REVOKE EXECUTE ON FUNCTION public.approve_tenant_reset(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_tenant_reset(uuid, boolean, text) TO authenticated;

COMMIT;
