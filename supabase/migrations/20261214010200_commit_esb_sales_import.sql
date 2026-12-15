BEGIN;

ALTER TABLE public.pos_upload_logs
  ADD COLUMN IF NOT EXISTS source_rows jsonb,
  ADD COLUMN IF NOT EXISTS mapping_decisions jsonb,
  ADD COLUMN IF NOT EXISTS superseded_at timestamptz;

ALTER TABLE public.recipes
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

CREATE FUNCTION public.commit_esb_sales_import_v1(
  p_branch_id uuid,
  p_period_start date,
  p_period_end date,
  p_mode text,
  p_dataset_hash text,
  p_legacy_hash text,
  p_filename text,
  p_category_filter text,
  p_source_rows jsonb,
  p_daily_theory jsonb,
  p_decisions jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_tenant uuid := public.bv2_auth_tenant_id();
  v_actor uuid := auth.uid();
  v_actor_name text;
  v_existing public.pos_upload_logs%ROWTYPE;
  v_reference bigint;
  v_sales_dates integer;
  v_materials integer;
  v_created jsonb := '[]'::jsonb;
  v_new_recipe record;
  v_recipe_id bigint;
  v_old_batch jsonb;
  v_replaced_at timestamptz;
  v_period text;
BEGIN
  IF v_actor IS NULL OR v_tenant IS NULL
    OR public.internal_actor_role() IS DISTINCT FROM 'head_bar'
    OR p_branch_id IS NULL
    OR p_branch_id IS DISTINCT FROM public.bv2_auth_branch_id()
    OR NOT EXISTS (
      SELECT 1 FROM public.branches b
      WHERE b.id = p_branch_id AND b.tenant_id = v_tenant AND b.is_active IS TRUE
    )
  THEN
    RAISE EXCEPTION 'Impor ESB memerlukan Head Bar dari cabang aktif.' USING ERRCODE = '42501';
  END IF;

  IF p_period_start IS NULL OR p_period_end IS NULL OR p_period_start > p_period_end
    OR p_mode IS NULL OR p_mode NOT IN ('append', 'overwrite')
    OR p_dataset_hash IS NULL OR p_dataset_hash !~ '^esb-v2-[a-f0-9]{64}$'
    OR jsonb_typeof(p_source_rows) IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_daily_theory) IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_decisions) IS DISTINCT FROM 'object'
  THEN
    RAISE EXCEPTION 'Data atau periode impor ESB tidak valid.' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_source_rows) = 0 OR EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_source_rows)
      AS s("salesDate" date, menu_name text, qty numeric, total numeric)
    WHERE s."salesDate" IS NULL OR s."salesDate" NOT BETWEEN p_period_start AND p_period_end
      OR nullif(btrim(s.menu_name), '') IS NULL OR s.qty IS NULL OR s.qty < 0 OR s.total IS NULL
  ) THEN
    RAISE EXCEPTION 'Tanggal, menu, kuantitas, atau subtotal ESB tidak valid.' USING ERRCODE = '22023';
  END IF;

  v_period := to_char(p_period_start, 'MM/YYYY');
  SELECT u.name INTO v_actor_name FROM public.users u WHERE u.id = v_actor;

  PERFORM pg_advisory_xact_lock(hashtextextended('esb:' || v_tenant::text || ':' || p_branch_id::text, 0));
  SELECT l.* INTO v_existing
  FROM public.pos_upload_logs l
  WHERE l.tenant_id = v_tenant AND l.branch_id = p_branch_id
    AND l.superseded_at IS NULL
    AND (l.file_hash = p_dataset_hash OR l.file_hash = p_legacy_hash)
  ORDER BY (l.file_hash = p_dataset_hash) DESC, l.id DESC
  LIMIT 1;
  IF FOUND AND (
    p_mode = 'append' OR (
      v_existing.file_hash = p_dataset_hash
      AND v_existing.period_start = p_period_start AND v_existing.period_end = p_period_end
      AND v_existing.mapping_decisions = p_decisions
      AND (
        SELECT coalesce(jsonb_agg(to_jsonb(incoming) ORDER BY incoming.sales_date, incoming.material_id), '[]'::jsonb)
        FROM jsonb_to_recordset(p_daily_theory) AS incoming(sales_date date, material_id bigint, stock_unit text,
          expected_qty numeric, expected_cost_value numeric, total_sold numeric)
      ) = (
        SELECT coalesce(jsonb_agg(jsonb_build_object('sales_date', existing_daily.sales_date, 'material_id', existing_daily.material_id,
          'stock_unit', existing_daily.stock_unit, 'expected_qty', existing_daily.expected_qty,
          'expected_cost_value', existing_daily.expected_cost_value, 'total_sold', existing_daily.total_sold)
          ORDER BY existing_daily.sales_date, existing_daily.material_id), '[]'::jsonb)
        FROM public.expected_usage_daily existing_daily
        WHERE existing_daily.tenant_id = v_tenant AND existing_daily.branch_id = p_branch_id AND existing_daily.source_file_hash = p_dataset_hash
      )
    )
  ) THEN
    RETURN jsonb_build_object(
      'success', true, 'duplicate', true, 'reference_id', v_existing.id,
      'duplicate_filename', v_existing.filename, 'theoretical_materials', 0,
      'message', 'File ESB sudah pernah diimpor. Penjualan dan pemakaian tetap sama.'
    );
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_daily_theory)
      AS d(sales_date date, material_id bigint, stock_unit text, expected_qty numeric, expected_cost_value numeric, total_sold numeric)
    LEFT JOIN public.materials m
      ON m.id = d.material_id AND m.tenant_id = v_tenant AND m.branch_id = p_branch_id AND m.is_active IS TRUE
    WHERE m.id IS NULL OR d.stock_unit IS DISTINCT FROM m.unit
      OR d.expected_qty IS NULL OR d.expected_qty <= 0 OR d.expected_cost_value IS NULL OR d.expected_cost_value < 0
      OR d.total_sold IS NULL OR d.total_sold <= 0 OR NOT EXISTS (
        SELECT 1 FROM jsonb_to_recordset(p_source_rows) AS s("salesDate" date)
        WHERE s."salesDate" = d.sales_date
      )
  ) OR EXISTS (
    SELECT 1 FROM jsonb_each(p_decisions) e
    WHERE e.value->>'type' = 'map' AND NOT coalesce((
      (e.value #>> '{target,kind}' = 'recipe' AND EXISTS (
        SELECT 1 FROM public.recipes r
        WHERE r.id::text = e.value #>> '{target,id}' AND r.tenant_id = v_tenant
          AND r.branch_id = p_branch_id AND r.deleted_at IS NULL
      )) OR
      (e.value #>> '{target,kind}' = 'material' AND EXISTS (
        SELECT 1 FROM public.materials m
        WHERE m.id::text = e.value #>> '{target,id}' AND m.tenant_id = v_tenant
          AND m.branch_id = p_branch_id AND m.is_active IS TRUE
      ))
    ), false)
  ) THEN
    RAISE EXCEPTION 'Mapping, material, satuan, atau teori di luar lingkup impor.' USING ERRCODE = '22023';
  END IF;

  IF p_mode = 'append' AND EXISTS (
    SELECT 1 FROM public.transactions t WHERE t.tenant_id = v_tenant AND t.branch_id = p_branch_id
      AND t.type = 'POS_SALE' AND t.date BETWEEN p_period_start AND p_period_end
  ) THEN
    RAISE EXCEPTION 'Periode penjualan sudah terisi. Periksa cakupan sebelum memilih Timpa Baru.' USING ERRCODE = '23505';
  END IF;

  IF p_mode = 'overwrite' THEN
    IF EXISTS (
      SELECT 1 FROM public.transactions t WHERE t.tenant_id = v_tenant AND t.branch_id = p_branch_id
        AND t.type = 'POS_SALE' AND t.date BETWEEN p_period_start AND p_period_end
        AND t.source_module IS DISTINCT FROM 'pos_import'
    ) OR EXISTS (
      SELECT 1 FROM public.expected_usage u WHERE u.tenant_id = v_tenant AND u.branch_id = p_branch_id
        AND u.week_start <= p_period_end AND u.week_end >= p_period_start
        AND (u.week_start < p_period_start OR u.week_end > p_period_end)
    ) OR EXISTS (
      SELECT 1 FROM public.pos_upload_logs l WHERE l.tenant_id = v_tenant AND l.branch_id = p_branch_id
        AND l.superseded_at IS NULL AND l.period_start <= p_period_end AND l.period_end >= p_period_start
        AND (l.period_start < p_period_start OR l.period_end > p_period_end)
    ) THEN
      RAISE EXCEPTION 'Periode memuat sumber penjualan lain atau batch yang melampaui cakupan. Timpa dibatalkan.' USING ERRCODE = '22023';
    END IF;

    v_replaced_at := clock_timestamp();
    SELECT jsonb_agg(l.id) INTO v_old_batch
    FROM public.pos_upload_logs l WHERE l.tenant_id = v_tenant AND l.branch_id = p_branch_id
      AND l.superseded_at IS NULL AND l.period_start >= p_period_start AND l.period_end <= p_period_end;

    UPDATE public.pos_upload_logs l SET superseded_at = v_replaced_at
    WHERE l.tenant_id = v_tenant AND l.branch_id = p_branch_id AND l.superseded_at IS NULL
      AND l.period_start >= p_period_start AND l.period_end <= p_period_end;

    DELETE FROM public.transactions t WHERE t.tenant_id = v_tenant AND t.branch_id = p_branch_id
      AND t.type = 'POS_SALE' AND t.source_module = 'pos_import' AND t.date BETWEEN p_period_start AND p_period_end;
    DELETE FROM public.expected_usage u WHERE u.tenant_id = v_tenant AND u.branch_id = p_branch_id
      AND u.week_start >= p_period_start AND u.week_end <= p_period_end;
    DELETE FROM public.expected_usage_daily d WHERE d.tenant_id = v_tenant AND d.branch_id = p_branch_id
      AND d.sales_date BETWEEN p_period_start AND p_period_end;
  END IF;

  FOR v_new_recipe IN
    SELECT DISTINCT ON (lower(btrim(e.value->>'menuName'))) e.value AS entry
    FROM jsonb_each(p_decisions) e WHERE e.value->>'type' = 'new'
      AND nullif(btrim(e.value->>'menuName'), '') IS NOT NULL
    ORDER BY lower(btrim(e.value->>'menuName')), e.key
  LOOP
    v_recipe_id := NULL;
    IF NOT EXISTS (
      SELECT 1 FROM public.recipes r WHERE r.tenant_id = v_tenant AND r.branch_id = p_branch_id
        AND lower(btrim(r.menu_name)) = lower(btrim(v_new_recipe.entry->>'menuName'))
    ) THEN
      INSERT INTO public.recipes (tenant_id, branch_id, menu_name, category, selling_price,
        selling_price_raw, subtotal, fix_cost, basic_cost, food_cost_pct, division)
      VALUES (v_tenant, p_branch_id, btrim(v_new_recipe.entry->>'menuName'),
        coalesce(nullif(btrim(v_new_recipe.entry->>'category'), ''), 'Lainnya'),
        greatest(0, round(coalesce((v_new_recipe.entry->>'price')::numeric, 0))),
        greatest(0, round(coalesce((v_new_recipe.entry->>'price')::numeric, 0))),
        0, 0, 0, 0, 'BAR')
      ON CONFLICT DO NOTHING RETURNING id INTO v_recipe_id;
    END IF;
    IF v_recipe_id IS NOT NULL THEN
      v_created := v_created || jsonb_build_array(jsonb_build_object(
        'id', v_recipe_id, 'name', v_new_recipe.entry->>'menuName', 'category', v_new_recipe.entry->>'category'));
    END IF;
  END LOOP;

  INSERT INTO public.transactions (tenant_id, branch_id, date, material_id, type, location, qty,
    amount, notes, created_by, source_module, source_record_id, idempotency_key)
  SELECT v_tenant, p_branch_id, s."salesDate", NULL, 'POS_SALE', 'RESTO', 1, SUM(s.total),
    'ESB Daily Sales Aggregation [' || p_dataset_hash || ']', v_actor,
    'pos_import', p_dataset_hash, 'pos-sale:' || p_dataset_hash || ':' || s."salesDate"
  FROM jsonb_to_recordset(p_source_rows) AS s("salesDate" date, total numeric)
  GROUP BY s."salesDate";
  GET DIAGNOSTICS v_sales_dates = ROW_COUNT;

  INSERT INTO public.expected_usage_daily (tenant_id, branch_id, sales_date, material_id, stock_unit,
    expected_qty, expected_cost_value, total_sold, source_file_hash)
  SELECT v_tenant, p_branch_id, d.sales_date, d.material_id, d.stock_unit,
    d.expected_qty, d.expected_cost_value, d.total_sold, p_dataset_hash
  FROM jsonb_to_recordset(p_daily_theory) AS d(sales_date date, material_id bigint, stock_unit text,
    expected_qty numeric, expected_cost_value numeric, total_sold numeric);

  INSERT INTO public.expected_usage (tenant_id, branch_id, week_start, week_end, material_id, expected_qty,
    expected_cost_value, unit_cost_snapshot, source_file_hash, total_sold, last_pos_filename, created_by)
  SELECT v_tenant, p_branch_id, p_period_start, p_period_end, d.material_id, SUM(d.expected_qty),
    SUM(d.expected_cost_value), SUM(d.expected_cost_value) / SUM(d.expected_qty),
    p_dataset_hash, round(SUM(d.total_sold)), p_filename, v_actor
  FROM public.expected_usage_daily d WHERE d.tenant_id = v_tenant AND d.branch_id = p_branch_id
    AND d.source_file_hash = p_dataset_hash
  GROUP BY d.material_id;
  GET DIAGNOSTICS v_materials = ROW_COUNT;

  UPDATE public.pos_upload_logs l
  SET filename = p_filename, period = v_period, source_rows = p_source_rows, mapping_decisions = p_decisions,
    superseded_at = NULL, total_rows = jsonb_array_length(p_source_rows), period_start = p_period_start,
    period_end = p_period_end, category_filter = p_category_filter, rows_inserted = v_sales_dates,
    updated_at = clock_timestamp()
  WHERE l.tenant_id = v_tenant AND l.branch_id = p_branch_id AND l.file_hash = p_dataset_hash
  RETURNING id INTO v_reference;
  IF v_reference IS NULL THEN
    INSERT INTO public.pos_upload_logs (tenant_id, branch_id, filename, file_hash, period, total_rows,
      period_start, period_end, category_filter, rows_inserted, source_rows, mapping_decisions)
    VALUES (v_tenant, p_branch_id, p_filename, p_dataset_hash, v_period, jsonb_array_length(p_source_rows),
      p_period_start, p_period_end, p_category_filter, v_sales_dates, p_source_rows, p_decisions)
    RETURNING id INTO v_reference;
  END IF;

  INSERT INTO public.audit_logs (tenant_id, user_id, actor_name, action, description, table_name, record_id, details)
  VALUES (v_tenant, v_actor, v_actor_name, 'IMPORT_ESB_SALES', 'Impor ESB tanpa mutasi stok fisik.',
    'pos_upload_logs', v_reference, jsonb_build_object('branch_id', p_branch_id, 'mode', p_mode,
      'dataset_hash', p_dataset_hash, 'sales_dates', v_sales_dates, 'materials', v_materials, 'replaced_batch_ids', v_old_batch,
      'prior_mapping_decisions', v_existing.mapping_decisions));

  RETURN jsonb_build_object('success', true, 'duplicate', false, 'reference_id', v_reference,
    'sales_dates', v_sales_dates, 'theoretical_materials', v_materials, 'created_recipes', v_created);
END;
$function$;

REVOKE ALL ON FUNCTION public.commit_esb_sales_import_v1(uuid,date,date,text,text,text,text,text,jsonb,jsonb,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_esb_sales_import_v1(uuid,date,date,text,text,text,text,text,jsonb,jsonb,jsonb)
  TO authenticated;

COMMIT;
