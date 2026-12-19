-- Perbaikan hasil retest P0 lintas role 19 Des 2026 (build ecb2d28).
--   F-2  Kirim/Terima antar cabang wajib menulis audit_logs.
--   F-4  Nilai OUT/IN antar cabang memakai WAC lokasi sumber (fallback harga terakhir),
--        dan unit_cost_snapshot diisi.
--   F-7  Nama bahan + satuan di-snapshot ke baris kiriman supaya cabang penerima tetap
--        melihat nama dan satuan walau RLS menyembunyikan baris bahan milik Central.
--   F-3  Pengeluaran aktual Owner tidak lagi menghitung OUT mutasi antar cabang
--        (source_module = 'inter_branch_dispatch') sebagai biaya.
-- Maju-saja: tidak mengubah data transaksi lama, hanya mengisi snapshot nama/satuan.
BEGIN;

ALTER TABLE public.inter_branch_transfer_items
  ADD COLUMN IF NOT EXISTS material_name text,
  ADD COLUMN IF NOT EXISTS unit text,
  ADD COLUMN IF NOT EXISTS unit_cost numeric;

-- Backfill snapshot nama/satuan untuk kiriman lama (tidak menyentuh qty/material_id).
UPDATE public.inter_branch_transfer_items i
SET material_name = m.name, unit = m.unit
FROM public.materials m
WHERE m.id = i.material_id AND i.tenant_id = m.tenant_id
  AND (i.material_name IS NULL OR i.unit IS NULL);

CREATE OR REPLACE FUNCTION public.dispatch_branch_shipment_v15(
  p_from uuid, p_to uuid, p_items jsonb, p_notes text, p_request bigint DEFAULT NULL
) RETURNS public.inter_branch_transfers
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor public.users%ROWTYPE;
  v_request public.transactions%ROWTYPE;
  v_matches bigint;
  v_available numeric;
  v_header public.inter_branch_transfers%ROWTYPE;
  v_item jsonb;
  v_material bigint;
  v_qty numeric;
  v_price numeric;
  v_name text;
  v_unit text;
  v_wac numeric;
  v_unit_cost numeric;
BEGIN
  SELECT * INTO v_actor FROM public.users WHERE id=auth.uid();
  IF auth.uid() IS NULL OR public.internal_actor_role() IS DISTINCT FROM 'central'
    OR p_from IS DISTINCT FROM v_actor.branch_id OR NOT EXISTS (
      SELECT 1 FROM public.branches WHERE id=p_from AND tenant_id=v_actor.tenant_id AND is_central AND is_active IS NOT FALSE
    ) THEN RAISE EXCEPTION 'Pengiriman hanya oleh Central.' USING ERRCODE='42501'; END IF;
  IF p_request IS NOT NULL THEN
    SELECT * INTO v_request FROM public.transactions WHERE id=p_request AND tenant_id=v_actor.tenant_id
      AND type='TRANSFER_REQUEST' AND NOT COALESCE(is_reversed,false) FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Permintaan tidak ditemukan.'; END IF;
    -- Retry idempoten: kiriman untuk permintaan ini sudah ada -> kembalikan tanpa posting/audit kedua.
    SELECT * INTO v_header FROM public.inter_branch_transfers WHERE request_transaction_id=p_request;
    IF FOUND THEN RETURN v_header; END IF;
    p_to := v_request.branch_id;
    IF p_from IS DISTINCT FROM public.active_central_warehouse_v16(v_actor.tenant_id) THEN
      RAISE EXCEPTION 'Tentukan satu gudang Central aktif untuk permintaan cabang.';
    END IF;
    SELECT count(*), min(material_id), min(available_qty) INTO v_matches, v_material, v_available
    FROM public.central_material_candidates_v16(v_actor.tenant_id,p_from,v_request.material_id);
    IF v_matches = 0 THEN RAISE EXCEPTION 'Padanan bahan aktif dengan satuan yang sama belum tersedia di gudang Central.'; END IF;
    IF v_matches > 1 THEN RAISE EXCEPTION 'Padanan bahan Central lebih dari satu. Periksa master bahan.'; END IF;
    IF v_available < v_request.qty THEN
      RAISE EXCEPTION 'Saldo gudang Central tidak cukup. Tersedia %, diminta %.', v_available, v_request.qty;
    END IF;
    p_notes := COALESCE(nullif(trim(p_notes),''),v_request.notes);
    p_items := jsonb_build_array(jsonb_build_object('material_id',v_material,'qty',v_request.qty));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.branches WHERE id=p_to AND tenant_id=v_actor.tenant_id AND NOT is_central AND is_active IS NOT FALSE) THEN
    RAISE EXCEPTION 'Cabang tujuan tidak valid.' USING ERRCODE='42501';
  END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items)=0 THEN RAISE EXCEPTION 'Tambahkan barang.'; END IF;
  INSERT INTO public.inter_branch_transfers(tenant_id,transfer_number,from_branch_id,to_branch_id,status,notes,dispatcher_id,request_transaction_id)
  VALUES (v_actor.tenant_id,'IBT-'||upper(replace(gen_random_uuid()::text,'-','')),p_from,p_to,'DRAFT',p_notes,v_actor.id,p_request)
  RETURNING * INTO v_header;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) ORDER BY (value->>'material_id')::bigint LOOP
    v_material := (v_item->>'material_id')::bigint;
    v_qty := (v_item->>'qty')::numeric;
    IF v_qty IS NULL OR v_qty<=0 OR v_qty='NaN'::numeric OR abs(v_qty)='Infinity'::numeric THEN RAISE EXCEPTION 'Qty kiriman tidak valid.'; END IF;
    UPDATE public.materials SET qty_central=qty_central-v_qty, updated_at=now()
    WHERE id=v_material AND tenant_id=v_actor.tenant_id AND branch_id=p_from AND is_active IS NOT FALSE AND qty_central>=v_qty
    RETURNING COALESCE(new_price,price,0), name, unit INTO v_price, v_name, v_unit;
    IF NOT FOUND THEN RAISE EXCEPTION 'Saldo Central tidak mencukupi.'; END IF;
    -- F-4: nilai persediaan keluar memakai WAC lokasi CENTRAL; harga terakhir hanya fallback.
    v_wac := NULL;
    SELECT NULLIF(c.average_unit_cost,0) INTO v_wac FROM public.material_location_costs c
    WHERE c.tenant_id=v_actor.tenant_id AND c.material_id=v_material AND c.location='CENTRAL'::public.stock_location
    LIMIT 1;
    v_unit_cost := COALESCE(v_wac, v_price, 0);
    INSERT INTO public.inter_branch_transfer_items(tenant_id,transfer_id,material_id,qty_dispatched,remarks,material_name,unit,unit_cost)
    VALUES (v_actor.tenant_id,v_header.id,v_material,v_qty,v_item->>'notes',v_name,v_unit,v_unit_cost);
    INSERT INTO public.transactions(tenant_id,branch_id,date,material_id,type,location,qty,amount,unit_cost_snapshot,created_by,notes,source_module,source_record_id)
    VALUES (v_actor.tenant_id,p_from,(now() AT TIME ZONE 'Asia/Jakarta')::date,v_material,'OUT','CENTRAL',-v_qty,
      round(v_qty*v_unit_cost),v_unit_cost,v_actor.id,'Kirim Antar Cabang ('||v_header.transfer_number||')','inter_branch_dispatch',v_header.id::text);
  END LOOP;
  UPDATE public.inter_branch_transfers SET status='DISPATCHED' WHERE id=v_header.id RETURNING * INTO v_header;
  -- F-2: jejak audit pengiriman (satu per kiriman; retry idempoten kembali lebih awal di atas).
  INSERT INTO public.audit_logs(tenant_id,user_id,action,description,table_name,target_entity,target_id,actor_name,new_data,is_system,created_at)
  VALUES (v_actor.tenant_id,v_actor.id,'INTER_BRANCH_DISPATCH','Kirim antar cabang ' || v_header.transfer_number || ' dari Central.',
    'inter_branch_transfers','inter_branch_transfers',v_header.id::text,v_actor.name,
    jsonb_build_object('transfer_number',v_header.transfer_number,'from_branch_id',v_header.from_branch_id,
      'to_branch_id',v_header.to_branch_id,'item_count',jsonb_array_length(p_items),'request_transaction_id',p_request),
    false,now());
  RETURN v_header;
END $$;

CREATE OR REPLACE FUNCTION public.receive_branch_shipment_v15(p_transfer_id uuid, p_items jsonb, p_proof text)
RETURNS public.inter_branch_transfers
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_actor public.users%ROWTYPE;
  v_header public.inter_branch_transfers%ROWTYPE;
  v_item public.inter_branch_transfer_items%ROWTYPE;
  v_source public.materials%ROWTYPE;
  v_destination bigint;
  v_qty numeric;
  v_unit_cost numeric;
  v_variance boolean := false;
  v_status public.transfer_status_enum;
BEGIN
  SELECT * INTO v_actor FROM public.users WHERE id = auth.uid();
  SELECT * INTO v_header FROM public.inter_branch_transfers WHERE id = p_transfer_id FOR UPDATE;
  IF NOT FOUND OR auth.uid() IS NULL OR COALESCE(public.internal_actor_role(), '') NOT IN ('bar','head_bar')
    OR v_actor.branch_id IS NULL OR v_header.tenant_id IS DISTINCT FROM v_actor.tenant_id
    OR v_header.to_branch_id IS DISTINCT FROM v_actor.branch_id THEN
    RAISE EXCEPTION 'Penerimaan hanya untuk Head Bar atau Bar cabang tujuan.' USING ERRCODE = '42501';
  END IF;
  IF v_header.status::text IN ('RECEIVED','VARIANCE_FLAGGED') THEN RETURN v_header; END IF;
  IF v_header.status::text IS DISTINCT FROM 'DISPATCHED' THEN RAISE EXCEPTION 'Kiriman belum dikirim.'; END IF;
  IF nullif(trim(p_proof), '') IS NULL
    OR split_part(p_proof, '/', 1) <> v_header.tenant_id::text
    OR split_part(p_proof, '/', 2) <> v_header.to_branch_id::text
    OR split_part(p_proof, '/', 3) <> p_transfer_id::text
    OR split_part(p_proof, '/', 4) <> v_actor.id::text
    OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id='branch-receipts' AND name=p_proof) THEN
    RAISE EXCEPTION 'Bukti penerimaan wajib diunggah untuk kiriman ini.';
  END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) = 0
    OR (SELECT count(*) FROM public.inter_branch_transfer_items WHERE transfer_id = p_transfer_id) <> jsonb_array_length(p_items)
    OR (SELECT count(DISTINCT (x->>'id')::uuid) FROM jsonb_array_elements(p_items) x) <> jsonb_array_length(p_items) THEN
    RAISE EXCEPTION 'Isi qty aktual untuk setiap item kiriman.';
  END IF;

  FOR v_item IN SELECT * FROM public.inter_branch_transfer_items WHERE transfer_id = p_transfer_id ORDER BY material_id, id
  LOOP
    SELECT (x->>'qty_received')::numeric INTO v_qty FROM jsonb_array_elements(p_items) x WHERE (x->>'id')::uuid = v_item.id;
    IF v_qty IS NULL OR v_qty < 0 OR v_qty = 'NaN'::numeric OR abs(v_qty) = 'Infinity'::numeric THEN RAISE EXCEPTION 'Qty penerimaan tidak valid.'; END IF;
    v_variance := v_variance OR v_qty IS DISTINCT FROM v_item.qty_dispatched;
    UPDATE public.inter_branch_transfer_items SET qty_received = v_qty, variance = v_qty - v_item.qty_dispatched WHERE id = v_item.id;
    IF v_qty = 0 THEN CONTINUE; END IF;
    SELECT * INTO STRICT v_source FROM public.materials WHERE id = v_item.material_id AND tenant_id = v_header.tenant_id AND branch_id = v_header.from_branch_id;
    PERFORM pg_advisory_xact_lock(hashtextextended(v_header.to_branch_id::text || ':' || lower(trim(v_source.name)), 0));
    SELECT id INTO v_destination FROM public.materials WHERE tenant_id = v_header.tenant_id AND branch_id = v_header.to_branch_id
      AND ((nullif(trim(v_source.item_code), '') IS NOT NULL AND lower(trim(item_code)) = lower(trim(v_source.item_code)))
        OR lower(trim(name)) = lower(trim(v_source.name)))
      ORDER BY (nullif(trim(v_source.item_code), '') IS NOT NULL AND lower(trim(item_code)) = lower(trim(v_source.item_code))) DESC NULLS LAST, id LIMIT 1 FOR UPDATE;
    IF NOT FOUND THEN
      INSERT INTO public.materials (tenant_id,branch_id,name,category,unit,full_pack,price,new_price,supplier,item_code,sku,qty_resto,qty_central)
      VALUES (v_header.tenant_id,v_header.to_branch_id,v_source.name,COALESCE(v_source.category,'Umum'),COALESCE(v_source.unit,'pcs'),
        COALESCE(v_source.full_pack,'1 pcs'),COALESCE(v_source.price,0),COALESCE(v_source.new_price,v_source.price,0),
        COALESCE(v_source.supplier,'-'),v_source.item_code,v_source.sku,0,0)
      RETURNING id INTO v_destination;
    END IF;
    UPDATE public.materials SET qty_resto = COALESCE(qty_resto,0) + v_qty, updated_at = now() WHERE id = v_destination;
    -- F-4: IN memakai biaya satuan yang sama dengan OUT pengiriman (snapshot saat dispatch).
    v_unit_cost := COALESCE(NULLIF(v_item.unit_cost,0), v_source.new_price, v_source.price, 0);
    INSERT INTO public.transactions (tenant_id,branch_id,date,material_id,type,location,qty,amount,unit_cost_snapshot,created_by,notes,source_module,source_record_id,idempotency_key)
    VALUES (v_header.tenant_id,v_header.to_branch_id,(now() AT TIME ZONE 'Asia/Jakarta')::date,v_destination,'IN','RESTO',v_qty,
      round(v_qty * v_unit_cost),v_unit_cost,v_actor.id,'Terima Antar Cabang (' || v_header.transfer_number || ')',
      'inter_branch_receipt',v_item.id::text,'inter-branch-receipt:' || v_item.id::text);
  END LOOP;
  v_status := CASE WHEN v_variance THEN 'VARIANCE_FLAGGED' ELSE 'RECEIVED' END;
  UPDATE public.inter_branch_transfers SET status = v_status, receiver_id = v_actor.id, receiver_name = v_actor.name,
    receipt_photo_url = p_proof, received_at = now()
  WHERE id = p_transfer_id RETURNING * INTO v_header;
  -- F-2: jejak audit penerimaan (satu per kiriman; panggilan ulang kembali lebih awal di atas).
  INSERT INTO public.audit_logs(tenant_id,user_id,action,description,table_name,target_entity,target_id,actor_name,new_data,is_system,created_at)
  VALUES (v_header.tenant_id,v_actor.id,'INTER_BRANCH_RECEIVE','Terima antar cabang ' || v_header.transfer_number || ' (' || v_status::text || ').',
    'inter_branch_transfers','inter_branch_transfers',v_header.id::text,v_actor.name,
    jsonb_build_object('transfer_number',v_header.transfer_number,'from_branch_id',v_header.from_branch_id,
      'to_branch_id',v_header.to_branch_id,'status',v_status::text,'has_variance',v_variance),
    false,now());
  RETURN v_header;
END $$;

-- F-3: mutasi Central -> cabang adalah perpindahan persediaan, bukan biaya pemakaian.
CREATE OR REPLACE FUNCTION public.get_owner_dashboard_finance_v19(p_start_date date, p_end_date date)
RETURNS TABLE(revenue numeric, actual_expense numeric, waste_loss numeric, theoretical_cogs numeric)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_tenant uuid := public.managed_staff_owner_tenant_v19();
BEGIN
  IF p_start_date IS NULL OR p_end_date IS NULL OR p_end_date < p_start_date THEN
    RAISE EXCEPTION 'Periode laporan Owner tidak valid.' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  WITH period_transactions AS MATERIALIZED (
    SELECT t.branch_id, t.date, t.type, abs(coalesce(t.amount, 0)) AS amount, t.source_record_id
    FROM public.transactions t
    JOIN public.branches b ON b.id = t.branch_id AND b.tenant_id = v_tenant
    WHERE t.tenant_id = v_tenant AND t.date BETWEEN p_start_date AND p_end_date
      AND t.is_reversed IS NOT TRUE
      AND t.type IN ('POS_SALE', 'OUT', 'PURCHASE_IN', 'WASTE', 'BREAKAGE', 'EXPIRED')
      AND NOT (t.type = 'OUT' AND t.source_module IS NOT DISTINCT FROM 'inter_branch_dispatch')
  ),
  branch_totals AS (
    SELECT coalesce(sum(t.amount) FILTER (WHERE t.type = 'POS_SALE'), 0) AS sales,
           coalesce(sum(t.amount) FILTER (WHERE t.type = 'OUT'), 0) AS stock_out,
           coalesce(sum(t.amount) FILTER (WHERE t.type = 'PURCHASE_IN'), 0) AS purchases,
           coalesce(sum(t.amount) FILTER (WHERE t.type IN ('WASTE', 'BREAKAGE', 'EXPIRED')), 0) AS waste
    FROM period_transactions t
    GROUP BY t.branch_id
  ),
  financial_totals AS (
    -- Apply the single-branch OUT-or-purchase rule before aggregating branches.
    SELECT coalesce(sum(b.sales), 0) AS sales,
           coalesce(sum(CASE WHEN b.stock_out > 0 THEN b.stock_out ELSE b.purchases END), 0) AS actual,
           coalesce(sum(b.waste), 0) AS waste
    FROM branch_totals b
  ),
  theory_totals AS (
    SELECT sum(e.expected_cost_value) AS cost,
           bool_and(e.coverage IN ('exact', 'legacy_period') AND e.expected_cost_value >= 0
             AND e.expected_cost_value IS NOT NULL AND m.id IS NOT NULL
             AND (e.stock_unit IS NULL OR public.material_unit_key_v18(e.stock_unit) =
               public.material_unit_key_v18(m.unit))) AS valid
    FROM public.get_expected_usage_for_range_v18(v_tenant, NULL, p_start_date, p_end_date) e
    JOIN public.branches b ON b.id = e.branch_id AND b.tenant_id = v_tenant
    LEFT JOIN public.materials m ON m.id = e.material_id AND m.tenant_id = v_tenant AND m.branch_id = e.branch_id
  )
  SELECT f.sales, f.actual, f.waste,
    CASE WHEN c.valid AND NOT EXISTS (
      SELECT 1 FROM period_transactions t
      WHERE t.type = 'POS_SALE' AND t.amount > 0
        AND NOT EXISTS (
          SELECT 1 FROM public.expected_usage_daily d
          WHERE d.tenant_id = v_tenant AND d.branch_id = t.branch_id AND d.sales_date = t.date
            AND d.source_file_hash = t.source_record_id
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.expected_usage l
          WHERE l.tenant_id = v_tenant AND l.branch_id = t.branch_id
            AND l.source_file_hash = t.source_record_id AND l.material_id IS NOT NULL
            AND l.week_start >= p_start_date AND l.week_end <= p_end_date
            AND t.date BETWEEN l.week_start AND l.week_end
            AND NOT EXISTS (
              SELECT 1 FROM public.expected_usage_daily d
              WHERE d.tenant_id = v_tenant AND d.branch_id = l.branch_id
                AND d.source_file_hash = l.source_file_hash
            )
        )
    ) THEN c.cost END
  FROM financial_totals f CROSS JOIN theory_totals c;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_owner_dashboard_finance_v19(date,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_owner_dashboard_finance_v19(date,date) TO authenticated;
REVOKE ALL ON FUNCTION public.dispatch_branch_shipment_v15(uuid,uuid,jsonb,text,bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dispatch_branch_shipment_v15(uuid,uuid,jsonb,text,bigint) TO authenticated;
REVOKE ALL ON FUNCTION public.receive_branch_shipment_v15(uuid,jsonb,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.receive_branch_shipment_v15(uuid,jsonb,text) TO authenticated;
NOTIFY pgrst, 'reload schema';

COMMIT;
