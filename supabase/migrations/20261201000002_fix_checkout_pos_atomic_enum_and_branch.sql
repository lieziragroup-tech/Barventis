-- Barventis v6.0 — Fix checkout_pos_atomic enum casts (42804) & branch_id / pos_daily_aggregates (v12+)
CREATE OR REPLACE FUNCTION public.checkout_pos_atomic(
  p_tenant_id uuid,
  p_user_id uuid,
  p_order_no text,
  p_total_amount numeric,
  p_payment_method text,
  p_order_items jsonb,
  p_deductions jsonb,
  p_transactions jsonb
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_order_id uuid;
  v_branch_id uuid;
  v_item jsonb;
  v_tx jsonb;
  v_deduct jsonb;
  v_tx_type public.transaction_type;
  v_tx_loc public.stock_location;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.bv2_is_superadmin() THEN
    IF p_tenant_id <> public.bv2_auth_tenant_id() THEN
      RAISE EXCEPTION 'Akses ditolak: tenant tidak cocok.';
    END IF;
  END IF;

  -- Resolve branch_id from ordered recipe, then user branch, then first tenant branch
  IF jsonb_array_length(COALESCE(p_order_items, '[]'::jsonb)) > 0 THEN
    SELECT r.branch_id INTO v_branch_id
    FROM public.recipes r
    WHERE r.id = (p_order_items->0->>'recipe_id')::bigint
    LIMIT 1;
  END IF;
  IF v_branch_id IS NULL THEN
    v_branch_id := public.bv2_auth_branch_id();
  END IF;
  IF v_branch_id IS NULL THEN
    SELECT b.id INTO v_branch_id
    FROM public.branches b
    WHERE b.tenant_id = p_tenant_id
    ORDER BY b.created_at ASC
    LIMIT 1;
  END IF;

  -- Insert POS Order
  INSERT INTO public.pos_orders (tenant_id, branch_id, order_no, total_amount, payment_method, created_by, created_at, updated_at)
  VALUES (p_tenant_id, v_branch_id, p_order_no, p_total_amount, COALESCE(p_payment_method, 'CASH'), p_user_id, now(), now())
  RETURNING id INTO v_order_id;

  -- Insert POS Order Items
  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_order_items, '[]'::jsonb))
  LOOP
    INSERT INTO public.pos_order_items (order_id, branch_id, recipe_id, qty, unit_price, subtotal, created_at)
    VALUES (
      v_order_id,
      v_branch_id,
      (v_item->>'recipe_id')::bigint,
      (v_item->>'qty')::int,
      (v_item->>'unit_price')::numeric,
      (v_item->>'subtotal')::numeric,
      now()
    );
  END LOOP;

  -- Atomic Stock Deduction via deduct_stock_atomic
  FOR v_deduct IN SELECT * FROM jsonb_array_elements(COALESCE(p_deductions, '[]'::jsonb))
  LOOP
    PERFORM public.deduct_stock_atomic((v_deduct->>'material_id')::bigint, (v_deduct->>'deduct_qty')::numeric);
  END LOOP;

  -- Insert Ledger Transactions with explicit enum casts (transaction_type & stock_location)
  FOR v_tx IN SELECT * FROM jsonb_array_elements(COALESCE(p_transactions, '[]'::jsonb))
  LOOP
    v_tx_type := COALESCE(NULLIF(v_tx->>'type', ''), 'POS_DEDUCTION')::public.transaction_type;
    v_tx_loc := COALESCE(NULLIF(UPPER(v_tx->>'location'), ''), 'RESTO')::public.stock_location;

    INSERT INTO public.transactions (tenant_id, branch_id, date, material_id, type, location, qty, amount, notes, created_by, created_at)
    VALUES (
      p_tenant_id,
      v_branch_id,
      (v_tx->>'date')::date,
      NULLIF(v_tx->>'material_id', '')::bigint,
      v_tx_type,
      v_tx_loc,
      (v_tx->>'qty')::numeric,
      (v_tx->>'amount')::numeric,
      v_tx->>'notes',
      p_user_id,
      now()
    );
  END LOOP;

  -- Upsert daily aggregate safely across both (tenant_id, branch_id, sales_date) and legacy indexes
  UPDATE public.pos_daily_aggregates
  SET total_transactions = COALESCE(total_transactions, 0) + 1,
      total_revenue = COALESCE(total_revenue, 0) + p_total_amount
  WHERE tenant_id = p_tenant_id
    AND sales_date = CURRENT_DATE
    AND (branch_id IS NOT DISTINCT FROM v_branch_id);

  IF NOT FOUND THEN
    INSERT INTO public.pos_daily_aggregates (tenant_id, branch_id, sales_date, total_transactions, total_revenue, created_at)
    VALUES (p_tenant_id, v_branch_id, CURRENT_DATE, 1, p_total_amount, now());
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.checkout_pos_atomic(uuid, uuid, text, numeric, text, jsonb, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.checkout_pos_atomic(uuid, uuid, text, numeric, text, jsonb, jsonb, jsonb) TO authenticated;
