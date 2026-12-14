BEGIN;

CREATE OR REPLACE FUNCTION public.delete_branch_cascade_v16(
  p_tenant_id uuid,
  p_branch_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor public.users%ROWTYPE;
  v_fallback_branch_id uuid;
  v_tbl text;
  v_tables text[] := ARRAY[
    'waste_logs',
    'production_trimming_batches',
    'production_run_items',
    'production_runs',
    'production_batch_ingredients',
    'production_batches',
    'material_lot_movements_v4',
    'material_open_lot_state',
    'daily_inventory_items',
    'daily_inventories',
    'material_batches',
    'daily_stock_counts',
    'stock_adjustments',
    'usage_variance',
    'expected_usage',
    'market_list_items',
    'market_lists',
    'invoice_items',
    'invoices',
    'physical_check_items',
    'physical_checks',
    'pos_transaction_items',
    'pos_transactions',
    'pos_daily_aggregates',
    'recipe_ingredients',
    'recipes',
    'stock_opname_items',
    'stock_opnames',
    'purchase_entries',
    'transactions',
    'material_location_costs',
    'unit_conversions',
    'area_role_mappings',
    'materials',
    'suppliers'
  ];
BEGIN
  SELECT * INTO v_actor FROM public.users WHERE id = auth.uid();
  IF p_tenant_id IS NULL OR v_actor.id IS NULL
     OR (public.internal_actor_role() = 'owner' AND v_actor.tenant_id = p_tenant_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'Hanya Owner tenant yang dapat menghapus cabang.' USING ERRCODE = '42501';
  END IF;

  PERFORM 1 FROM public.tenants WHERE id = p_tenant_id FOR UPDATE;
  PERFORM 1 FROM public.branches WHERE tenant_id = p_tenant_id AND id = p_branch_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cabang tidak ditemukan pada tenant aktif.' USING ERRCODE = '22023';
  END IF;

  SELECT id INTO v_fallback_branch_id
  FROM public.branches
  WHERE tenant_id = p_tenant_id AND id <> p_branch_id AND is_active IS TRUE
  ORDER BY is_central ASC NULLS FIRST, created_at ASC, id
  LIMIT 1;

  IF v_fallback_branch_id IS NULL THEN
    RAISE EXCEPTION 'Tenant harus menyisakan minimal satu cabang aktif.' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.users u
    JOIN public.branches b ON b.id = v_fallback_branch_id
    WHERE u.tenant_id = p_tenant_id AND u.branch_id = p_branch_id
      AND (lower(trim(u.role::text)) = 'central') IS DISTINCT FROM (b.is_central IS TRUE)
  ) THEN
    RAISE EXCEPTION 'Pindahkan staf ke cabang yang sesuai sebelum menghapus cabang ini.' USING ERRCODE = '22023';
  END IF;

  -- Reassign users to fallback active branch so login accounts remain intact
  UPDATE public.users
  SET branch_id = v_fallback_branch_id
  WHERE tenant_id = p_tenant_id AND branch_id = p_branch_id;

  DELETE FROM public.inter_branch_transfer_items item
  USING public.inter_branch_transfers transfer
  WHERE item.transfer_id = transfer.id AND item.tenant_id = p_tenant_id
    AND transfer.tenant_id = p_tenant_id
    AND p_branch_id IN (transfer.from_branch_id, transfer.to_branch_id);
  DELETE FROM public.inter_branch_transfers
  WHERE tenant_id = p_tenant_id AND p_branch_id IN (from_branch_id, to_branch_id);

  FOREACH v_tbl IN ARRAY v_tables LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = v_tbl AND column_name = 'branch_id'
    ) AND EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = v_tbl AND column_name = 'tenant_id'
    ) THEN
      EXECUTE format('DELETE FROM public.%I WHERE tenant_id = $1 AND branch_id = $2', v_tbl)
      USING p_tenant_id, p_branch_id;
    END IF;
  END LOOP;

  DELETE FROM public.branches WHERE tenant_id = p_tenant_id AND id = p_branch_id;

  INSERT INTO public.audit_logs (tenant_id, user_id, actor_name, action, description, target_entity, target_id, details)
  VALUES (p_tenant_id, v_actor.id, v_actor.name, 'DELETE_BRANCH', 'Cabang dihapus dan staf dipindahkan.',
    'branches', p_branch_id::text, jsonb_build_object('reassigned_branch_id', v_fallback_branch_id));

  RETURN jsonb_build_object(
    'status', 'deleted',
    'deleted_branch_id', p_branch_id,
    'reassigned_branch_id', v_fallback_branch_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_tenant_reset(
  p_request_id uuid,
  p_approve boolean,
  p_rejection_reason text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_req public.tenant_reset_requests%ROWTYPE;
BEGIN
  IF public.internal_actor_role() IS DISTINCT FROM 'superadmin' THEN
    RAISE EXCEPTION 'AUTH: Hanya Superadmin yang dapat memproses permintaan reset.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_req FROM public.tenant_reset_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Permintaan reset tidak ditemukan.';
  END IF;

  IF v_req.status::text IS DISTINCT FROM 'PENDING' THEN
    RETURN jsonb_build_object('id', p_request_id, 'status', v_req.status);
  END IF;

  IF NOT COALESCE(p_approve, false) THEN
    UPDATE public.tenant_reset_requests
    SET status = 'REJECTED'::public.reset_request_status,
        approved_by = auth.uid(),
        approved_at = now(),
        notes = p_rejection_reason,
        updated_at = now()
    WHERE id = p_request_id;
    INSERT INTO public.audit_logs (tenant_id, user_id, action, description, target_entity, target_id)
    VALUES (v_req.tenant_id, auth.uid(), 'TENANT_RESET_REJECTED', 'Permintaan reset ditolak.',
      'tenant_reset_requests', p_request_id::text);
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

  INSERT INTO public.audit_logs (tenant_id, user_id, action, description, target_entity, target_id)
  VALUES (v_req.tenant_id, auth.uid(), 'TENANT_RESET_APPROVED', 'Permintaan reset diselesaikan.',
    'tenant_reset_requests', p_request_id::text);
  RETURN jsonb_build_object('id', p_request_id, 'status', 'COMPLETED');
END;
$$;

REVOKE ALL ON FUNCTION public.delete_branch_cascade_v16(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_tenant_reset(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_branch_cascade_v16(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.approve_tenant_reset(uuid, boolean, text) TO authenticated;

COMMIT;
