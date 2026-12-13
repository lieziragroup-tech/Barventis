BEGIN;

-- A request or PO without an explicit warehouse belongs to the sole active Central.
CREATE FUNCTION public.active_central_warehouse_v16(p_tenant uuid)
RETURNS uuid LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT CASE WHEN count(*) = 1 THEN min(b.id::text)::uuid END
  FROM public.branches b
  WHERE b.tenant_id = p_tenant AND b.is_central AND b.is_active IS NOT FALSE
$$;

CREATE FUNCTION public.central_material_candidates_v16(p_tenant uuid, p_branch uuid, p_material bigint)
RETURNS TABLE(material_id bigint, available_qty numeric)
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT candidate.id, COALESCE(candidate.qty_central,0)
  FROM public.materials source
  JOIN LATERAL (
    SELECT m.id, m.qty_central,
           dense_rank() OVER (ORDER BY (NULLIF(lower(trim(m.item_code)), '') IS NOT NULL
              AND lower(trim(m.item_code)) IS NOT DISTINCT FROM lower(trim(source.item_code))) DESC) AS priority
    FROM public.materials m
    WHERE m.tenant_id = p_tenant AND m.branch_id = p_branch AND m.is_active IS NOT FALSE
      AND lower(trim(m.unit)) = lower(trim(source.unit))
      AND (
        (NULLIF(trim(source.item_code),'') IS NOT NULL AND lower(trim(m.item_code)) = lower(trim(source.item_code)))
        OR (lower(trim(m.name)) = lower(trim(source.name))
           AND (NULLIF(trim(source.item_code),'') IS NULL OR NULLIF(trim(m.item_code),'') IS NULL))
      )
  ) candidate ON candidate.priority = 1
  WHERE source.id = p_material AND source.tenant_id = p_tenant
$$;

REVOKE ALL ON FUNCTION public.active_central_warehouse_v16(uuid),
  public.central_material_candidates_v16(uuid,uuid,bigint) FROM PUBLIC, anon, authenticated;

CREATE VIEW public.central_purchase_order_rows_v16 AS
SELECT i.*, COALESCE((
  SELECT jsonb_agg(to_jsonb(ii) || jsonb_build_object(
    'materials', CASE WHEN m.id IS NOT NULL THEN jsonb_build_object('name',m.name,'unit',m.unit) END
  ) ORDER BY ii.id)
  FROM public.invoice_items ii
  LEFT JOIN public.materials m ON m.id=ii.material_id AND m.tenant_id=i.tenant_id
  WHERE ii.invoice_id=i.id AND ii.tenant_id=i.tenant_id
), '[]'::jsonb) AS invoice_items
FROM public.invoices i
WHERE i.location::text='CENTRAL';

REVOKE ALL ON public.central_purchase_order_rows_v16 FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.list_central_purchase_orders_v16()
RETURNS SETOF public.central_purchase_order_rows_v16
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT orders.*
  FROM public.central_purchase_order_rows_v16 orders
  WHERE orders.tenant_id=public.bv2_auth_tenant_id()
    AND public.internal_actor_role()='central'
    AND public.bv2_auth_branch_id()=public.active_central_warehouse_v16(public.bv2_auth_tenant_id())
$$;

REVOKE ALL ON FUNCTION public.list_central_purchase_orders_v16() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_central_purchase_orders_v16() TO authenticated;

CREATE FUNCTION public.check_central_purchase_order_v16(
  p_invoice_id bigint, p_workflow text, p_notes text,
  p_proof text, p_items jsonb, p_rejection_reason text
) RETURNS public.invoices
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_invoice public.invoices%ROWTYPE;
  v_tenant uuid := public.bv2_auth_tenant_id();
  v_current text;
  v_item jsonb;
  v_qty numeric;
  v_price numeric;
BEGIN
  IF public.internal_actor_role() IS DISTINCT FROM 'central'
    OR public.active_central_warehouse_v16(v_tenant) IS NULL
    OR public.bv2_auth_branch_id() IS DISTINCT FROM public.active_central_warehouse_v16(v_tenant) THEN
    RAISE EXCEPTION 'Pemeriksaan PO hanya untuk gudang Central aktif.' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_invoice FROM public.invoices
  WHERE id=p_invoice_id AND tenant_id=v_tenant AND location::text='CENTRAL' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PO Central tidak ditemukan.' USING ERRCODE='42501'; END IF;

  v_current := upper(COALESCE(v_invoice.workflow_status,v_invoice.approval_status,v_invoice.status::text));
  IF v_invoice.status::text NOT IN ('DRAFT','SENT') OR NOT COALESCE(
    (p_workflow='ON_CHECKED' AND v_current IN ('IN_ORDER','APPROVED','SENT','ON_CHECKED'))
    OR (p_workflow='REJECTED' AND v_current='ON_CHECKED' AND nullif(trim(p_rejection_reason),'') IS NOT NULL)
    OR (p_workflow='CANCELED' AND v_current IN ('DRAFT','REQUESTED','ON_REVIEW','VALIDATION_SUPPLIER','PENDING_HEADBAR')
      AND nullif(trim(p_rejection_reason),'') IS NOT NULL),false
  ) THEN RAISE EXCEPTION 'Perubahan status PO Central tidak valid.'; END IF;

  IF p_items IS NOT NULL THEN
    IF p_workflow <> 'ON_CHECKED' OR v_current <> 'ON_CHECKED'
      OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'Perubahan item hanya tersedia saat pemeriksaan PO.';
    END IF;
    IF jsonb_array_length(p_items) <>
         (SELECT count(*) FROM public.invoice_items WHERE invoice_id=p_invoice_id AND tenant_id=v_tenant)
      OR jsonb_array_length(p_items) <>
         (SELECT count(DISTINCT x->>'id') FROM jsonb_array_elements(p_items) x) THEN
      RAISE EXCEPTION 'Checklist harus memuat setiap item PO satu kali.';
    END IF;
    FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
      v_qty := (v_item->>'qty')::numeric;
      v_price := (v_item->>'unit_price')::numeric;
      IF NOT COALESCE(v_qty > 0 AND v_qty < 'Infinity'::numeric
        AND v_price >= 0 AND v_price < 'Infinity'::numeric,false) THEN
        RAISE EXCEPTION 'Qty atau harga item PO tidak valid.';
      END IF;
      UPDATE public.invoice_items SET qty=v_qty, unit_price=v_price, updated_at=now()
      WHERE id=(v_item->>'id')::bigint AND invoice_id=p_invoice_id AND tenant_id=v_tenant;
      IF NOT FOUND THEN RAISE EXCEPTION 'Item PO tidak ditemukan.'; END IF;
    END LOOP;
  END IF;

  UPDATE public.invoices
  SET status=(CASE WHEN p_workflow='CANCELED' THEN 'CANCELLED' ELSE 'SENT' END)::public.invoice_status,
    workflow_status=p_workflow, approval_status=p_workflow,
    total=CASE WHEN p_items IS NULL THEN total ELSE
      (SELECT sum(qty*unit_price) FROM public.invoice_items WHERE invoice_id=p_invoice_id AND tenant_id=v_tenant) END,
    notes=COALESCE(p_notes,notes), receipt_photo_url=COALESCE(nullif(trim(p_proof),''),receipt_photo_url),
    updated_at=now()
  WHERE id=p_invoice_id RETURNING * INTO v_invoice;
  RETURN v_invoice;
END $$;

REVOKE ALL ON FUNCTION public.check_central_purchase_order_v16(bigint,text,text,text,jsonb,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_central_purchase_order_v16(bigint,text,text,text,jsonb,text) TO authenticated;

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
    RETURNING COALESCE(new_price,price,0) INTO v_price;
    IF NOT FOUND THEN RAISE EXCEPTION 'Saldo Central tidak mencukupi.'; END IF;
    INSERT INTO public.inter_branch_transfer_items(tenant_id,transfer_id,material_id,qty_dispatched,remarks)
    VALUES (v_actor.tenant_id,v_header.id,v_material,v_qty,v_item->>'notes');
    INSERT INTO public.transactions(tenant_id,branch_id,date,material_id,type,location,qty,amount,created_by,notes,source_module,source_record_id)
    VALUES (v_actor.tenant_id,p_from,(now() AT TIME ZONE 'Asia/Jakarta')::date,v_material,'OUT','CENTRAL',-v_qty,
      round(v_qty*v_price),v_actor.id,'Kirim Antar Cabang ('||v_header.transfer_number||')','inter_branch_dispatch',v_header.id::text);
  END LOOP;
  UPDATE public.inter_branch_transfers SET status='DISPATCHED' WHERE id=v_header.id RETURNING * INTO v_header;
  RETURN v_header;
END $$;

CREATE OR REPLACE FUNCTION public.list_pending_branch_requests_v15()
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT to_jsonb(t) || jsonb_build_object('materials',jsonb_build_object(
    'id',m.id,'name',m.name,'sku',m.sku,'unit',m.unit,'qty_resto',m.qty_resto,'qty_central',CASE WHEN readiness.matches=1 THEN readiness.available END),
    'central_readiness', CASE WHEN public.internal_actor_role()='central' THEN
      CASE WHEN readiness.warehouse IS NULL THEN 'WAREHOUSE_UNAVAILABLE'
        WHEN readiness.matches=0 THEN 'MATERIAL_MISSING'
        WHEN readiness.matches>1 THEN 'MATERIAL_AMBIGUOUS'
        WHEN readiness.available<t.qty THEN 'INSUFFICIENT_STOCK'
        ELSE 'READY' END END)
  FROM public.transactions t JOIN public.materials m ON m.id=t.material_id AND m.tenant_id=t.tenant_id
  LEFT JOIN LATERAL (
    SELECT b.warehouse, count(c.material_id) AS matches, min(c.available_qty) AS available
    FROM (SELECT public.active_central_warehouse_v16(t.tenant_id) AS warehouse) b
    LEFT JOIN LATERAL public.central_material_candidates_v16(t.tenant_id,b.warehouse,t.material_id) c ON true
    WHERE public.internal_actor_role()='central' AND b.warehouse=public.bv2_auth_branch_id()
    GROUP BY b.warehouse
  ) readiness ON true
  WHERE t.tenant_id=public.bv2_auth_tenant_id() AND t.type='TRANSFER_REQUEST' AND NOT COALESCE(t.is_reversed,false)
    AND (public.internal_actor_role()='central' OR
      (public.internal_actor_role()='head_bar' AND t.branch_id=public.bv2_auth_branch_id()))
    AND NOT EXISTS (SELECT 1 FROM public.inter_branch_transfers h WHERE h.request_transaction_id=t.id)
    AND NOT EXISTS (SELECT 1 FROM public.transactions r WHERE r.tenant_id=t.tenant_id AND r.type='TRANSFER'
      AND position('[REQ_ID:'||t.id::text||']' in COALESCE(r.notes,''))>0)
  ORDER BY t.id DESC
$$;

CREATE OR REPLACE FUNCTION public.receive_purchase_order_v15(p_invoice_id bigint,p_tenant_id uuid,p_date date,p_proof jsonb,p_prices jsonb)
RETURNS public.invoices
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_invoice public.invoices%ROWTYPE;
  v_role text := public.internal_actor_role();
  v_item jsonb;
  v_price numeric;
  v_item_id bigint;
  v_central uuid;
  v_line record;
  v_material bigint;
  v_matches bigint;
  v_purchase bigint;
  v_result jsonb;
  v_date date := COALESCE(p_date,(now() AT TIME ZONE 'Asia/Jakarta')::date);
BEGIN
  SELECT * INTO v_invoice FROM public.invoices WHERE id=p_invoice_id AND tenant_id=p_tenant_id FOR UPDATE;
  IF NOT FOUND OR auth.uid() IS NULL OR p_tenant_id IS DISTINCT FROM public.bv2_auth_tenant_id()
    OR NOT COALESCE((v_invoice.location::text='CENTRAL' AND v_role='central') OR
       (v_invoice.location::text='RESTO' AND v_role IN ('bar','head_bar') AND v_invoice.branch_id=public.bv2_auth_branch_id()),false) THEN
    RAISE EXCEPTION 'Penerima PO tidak berwenang untuk lokasi ini.' USING ERRCODE='42501';
  END IF;
  IF v_invoice.location::text='CENTRAL' THEN
    v_central := public.active_central_warehouse_v16(p_tenant_id);
    IF v_central IS NULL OR public.bv2_auth_branch_id() IS DISTINCT FROM v_central THEN
      RAISE EXCEPTION 'Penerimaan PO memerlukan gudang Central aktif yang ditugaskan.' USING ERRCODE='42501';
    END IF;
  END IF;
  IF v_invoice.status::text='RECEIVED' THEN RETURN v_invoice; END IF;
  IF v_invoice.status::text NOT IN ('DRAFT','SENT') OR
    upper(COALESCE(v_invoice.workflow_status,v_invoice.approval_status,'')) NOT IN ('ON_CHECKED','IN_ORDER','ARRIVED') THEN
    RAISE EXCEPTION 'PO belum siap diterima.';
  END IF;
  UPDATE public.invoices SET
    receipt_photo_url=COALESCE(nullif(trim(p_proof->>'photo'),''),receipt_photo_url),
    receipt_signature_url=COALESCE(nullif(trim(p_proof->>'signature'),''),receipt_signature_url),
    receipt_gps=COALESCE(nullif(trim(p_proof->>'gps'),''),receipt_gps),
    delivery_note_no=COALESCE(nullif(trim(p_proof->>'delivery_note_no'),''),delivery_note_no),
    delivery_note_photo_url=COALESCE(nullif(trim(p_proof->>'delivery_note_photo_url'),''),delivery_note_photo_url)
  WHERE id=p_invoice_id RETURNING * INTO v_invoice;
  IF nullif(trim(v_invoice.receipt_photo_url),'') IS NULL THEN RAISE EXCEPTION 'Bukti penerimaan PO wajib diisi.'; END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(COALESCE(p_prices,'[]'::jsonb)) LOOP
    v_price := (v_item->>'unit_price')::numeric;
    IF v_price IS NULL OR v_price < 0 OR v_price='NaN'::numeric OR abs(v_price)='Infinity'::numeric THEN RAISE EXCEPTION 'Harga penerimaan tidak valid.'; END IF;
    UPDATE public.invoice_items SET unit_price=v_price
    WHERE invoice_id=p_invoice_id AND tenant_id=p_tenant_id AND
      (CASE WHEN nullif(v_item->>'id','') IS NOT NULL THEN id=(v_item->>'id')::bigint ELSE material_id=(v_item->>'material_id')::bigint END)
    RETURNING id INTO v_item_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Item PO tidak ditemukan.'; END IF;
  END LOOP;

  IF jsonb_array_length(COALESCE(p_prices,'[]'::jsonb)) > 0 THEN
    UPDATE public.invoices SET total=(SELECT sum(qty*unit_price) FROM public.invoice_items WHERE invoice_id=p_invoice_id),
      price_adjusted_on_receipt=true,
      actual_receipt_total=(SELECT sum(qty*unit_price) FROM public.invoice_items WHERE invoice_id=p_invoice_id)
    WHERE id=p_invoice_id;
  END IF;

  IF v_central IS NULL THEN
    PERFORM public.atomic_receive_invoice_wac_v3(p_invoice_id,p_tenant_id,auth.uid(),v_date);
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.invoice_items WHERE invoice_id=p_invoice_id AND tenant_id=p_tenant_id) THEN
      RAISE EXCEPTION 'PO tidak memiliki item pembelian.';
    END IF;
    FOR v_line IN
      SELECT ii.id, ii.material_id, ii.qty, ii.unit_price, m.unit
      FROM public.invoice_items ii
      LEFT JOIN public.materials m ON m.id=ii.material_id AND m.tenant_id=p_tenant_id
      WHERE ii.invoice_id=p_invoice_id AND ii.tenant_id=p_tenant_id
      ORDER BY ii.id
    LOOP
      SELECT count(*), min(material_id) INTO v_matches, v_material
      FROM public.central_material_candidates_v16(p_tenant_id,v_central,v_line.material_id);
      IF v_matches <> 1 THEN
        RAISE EXCEPTION 'Item PO % memerlukan satu padanan bahan aktif dengan satuan yang sama di gudang Central.', v_line.id;
      END IF;
      v_result := public.atomic_record_purchase_location_wac(
        p_tenant_id,v_material,v_invoice.supplier_id,v_line.qty,v_line.unit,v_line.unit_price,
        v_date,'CENTRAL',auth.uid(),'Penerimaan PO ' || v_invoice.invoice_no,
        NULL,'po-receipt:' || p_invoice_id::text || ':' || v_line.id::text
      );
      v_purchase := NULLIF(v_result->>'purchase_id','')::bigint;
      UPDATE public.purchase_entries SET invoice_id=p_invoice_id, branch_id=v_central,
        destination_location='CENTRAL', updated_at=now()
      WHERE id=v_purchase AND tenant_id=p_tenant_id;
    END LOOP;

    UPDATE public.invoices SET status='RECEIVED',received_date=v_date,updated_at=now()
    WHERE id=p_invoice_id;
    INSERT INTO public.audit_logs(tenant_id,user_id,action,description,table_name,record_id,new_data,is_system,created_at)
    VALUES (p_tenant_id,auth.uid(),'RECEIVE_PO_WAC','Penerimaan PO Central diposting ke gudang tujuan.',
      'invoices',p_invoice_id,jsonb_build_object('branch_id',v_central,'location','CENTRAL','received_date',v_date),false,now());
  END IF;
  UPDATE public.invoices SET workflow_status='ACCEPTED', approval_status='ACCEPTED'
  WHERE id=p_invoice_id RETURNING * INTO v_invoice;
  RETURN v_invoice;
END $$;

REVOKE ALL ON FUNCTION public.dispatch_branch_shipment_v15(uuid,uuid,jsonb,text,bigint),
  public.list_pending_branch_requests_v15(), public.receive_purchase_order_v15(bigint,uuid,date,jsonb,jsonb)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dispatch_branch_shipment_v15(uuid,uuid,jsonb,text,bigint),
  public.list_pending_branch_requests_v15(), public.receive_purchase_order_v15(bigint,uuid,date,jsonb,jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
