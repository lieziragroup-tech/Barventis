-- Diterapkan ke database live 30 Des 2026 sebagai 20261230092049 po_item_not_arrived.
-- Barang PO yang tidak datang: baris tetap ada dengan qty 0 (jumlah datang), pesanan disimpan di ordered_qty.
-- Fungsi penerimaan melewati baris 0. Definisi fungsi lama disalin dari database live, lalu diubah seperlunya.
-- Harus diterapkan SEBELUM aplikasi yang mengirim not_arrived dirilis. Untuk data yang sudah ada perilakunya sama.
-- Rollback: supabase/rollback/20261230000009_rollback_po_item_not_arrived.sql

ALTER TABLE public.invoice_items ADD COLUMN IF NOT EXISTS ordered_qty numeric;
ALTER TABLE public.invoice_items DROP CONSTRAINT IF EXISTS invoice_items_ordered_qty_positive;
ALTER TABLE public.invoice_items ADD CONSTRAINT invoice_items_ordered_qty_positive CHECK (ordered_qty IS NULL OR ordered_qty > 0);
-- "IS NOT NULL" wajib: CHECK meloloskan hasil NULL.
ALTER TABLE public.invoice_items DROP CONSTRAINT IF EXISTS invoice_items_qty_positive;
ALTER TABLE public.invoice_items ADD CONSTRAINT invoice_items_qty_positive
  CHECK (qty > 0 OR (qty = 0 AND ordered_qty IS NOT NULL AND ordered_qty > 0));

CREATE OR REPLACE FUNCTION public.replace_po_items_v1(p_invoice_id bigint, p_items jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $function$
DECLARE
  v_invoice public.invoices%ROWTYPE;
  v_checking boolean;
  v_ordered jsonb;
BEGIN
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR p_items = '[]'::jsonb THEN
    RAISE EXCEPTION 'Daftar barang PO kosong.';
  END IF;
  SELECT * INTO v_invoice FROM public.invoices WHERE id = p_invoice_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PO tidak ditemukan.' USING ERRCODE = '42501';
  END IF;
  v_checking := upper(COALESCE(v_invoice.workflow_status, v_invoice.approval_status, v_invoice.status::text)) = 'ON_CHECKED';

  -- Jumlah 0 hanya sah bagi barang yang ditandai tidak datang, saat PO diperiksa.
  IF EXISTS (SELECT 1 FROM jsonb_to_recordset(p_items) AS i(qty numeric, not_arrived boolean)
             WHERE i.qty = 0 AND NOT (v_checking AND COALESCE(i.not_arrived, false))) THEN
    RAISE EXCEPTION 'Jumlah barang PO harus lebih dari 0.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_to_recordset(p_items) AS i(qty numeric) WHERE i.qty > 0) THEN
    RAISE EXCEPTION 'Minimal satu barang harus datang. Bila tidak ada, pilih Reject.';
  END IF;

  -- Angka pesanan dibawa dari baris lama, sehingga tidak tertimpa saat checklist disimpan ulang.
  IF v_checking THEN
    SELECT jsonb_object_agg(material_id::text, COALESCE(ordered_qty, qty)) INTO v_ordered
    FROM public.invoice_items
    WHERE invoice_id = p_invoice_id AND tenant_id = v_invoice.tenant_id AND material_id IS NOT NULL;
  END IF;

  DELETE FROM public.invoice_items WHERE invoice_id = p_invoice_id AND tenant_id = v_invoice.tenant_id;
  INSERT INTO public.invoice_items (invoice_id, tenant_id, branch_id, material_id, qty, unit_price, ordered_qty)
  SELECT p_invoice_id, v_invoice.tenant_id, v_invoice.branch_id, i.material_id, i.qty, i.unit_price,
    (v_ordered ->> i.material_id::text)::numeric
  FROM jsonb_to_recordset(p_items) AS i(material_id bigint, qty numeric, unit_price numeric);
END
$function$;

REVOKE ALL ON FUNCTION public.replace_po_items_v1(bigint, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.replace_po_items_v1(bigint, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.check_central_purchase_order_v16(p_invoice_id bigint, p_workflow text, p_notes text, p_proof text, p_items jsonb, p_rejection_reason text)
 RETURNS public.invoices
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      IF NOT COALESCE((v_qty > 0 OR (v_qty = 0 AND (v_item->>'not_arrived')::boolean)) AND v_qty < 'Infinity'::numeric
        AND v_price >= 0 AND v_price < 'Infinity'::numeric,false) THEN
        RAISE EXCEPTION 'Qty atau harga item PO tidak valid.';
      END IF;
      UPDATE public.invoice_items SET qty=v_qty, ordered_qty=COALESCE(ordered_qty, qty), unit_price=v_price, updated_at=now()
      WHERE id=(v_item->>'id')::bigint AND invoice_id=p_invoice_id AND tenant_id=v_tenant;
      IF NOT FOUND THEN RAISE EXCEPTION 'Item PO tidak ditemukan.'; END IF;
    END LOOP;
    IF NOT EXISTS (SELECT 1 FROM public.invoice_items WHERE invoice_id=p_invoice_id AND tenant_id=v_tenant AND qty>0) THEN
      RAISE EXCEPTION 'Minimal satu barang harus datang. Bila tidak ada, pilih Reject.';
    END IF;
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
END $function$;

CREATE OR REPLACE FUNCTION public.atomic_receive_invoice_wac_v3(p_invoice_id bigint, p_tenant_id uuid, p_user_id uuid, p_received_date date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_invoice public.invoices%ROWTYPE;
  v_item record;
  v_material public.materials%ROWTYPE;
  v_result jsonb;
  v_purchase_id bigint;
  v_date date := COALESCE(p_received_date, CURRENT_DATE);
  v_user_id uuid := COALESCE(auth.uid(), p_user_id);
  v_processed integer := 0;
BEGIN
  IF p_tenant_id IS NULL OR (public.get_auth_tenant_id() IS DISTINCT FROM p_tenant_id AND NOT public.is_super_admin()) THEN
    RAISE EXCEPTION 'Akses tenant ditolak.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_invoice FROM public.invoices
  WHERE id = p_invoice_id AND tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invoice tidak ditemukan atau bukan milik tenant ini.'; END IF;
  IF v_invoice.status::text = 'RECEIVED' THEN
    RETURN jsonb_build_object('success', true, 'duplicate', true, 'invoice_id', p_invoice_id,
      'message', 'Invoice sudah berstatus RECEIVED; tidak ada mutasi pembelian tambahan.');
  END IF;
  IF v_invoice.status::text IN ('CANCELLED') THEN RAISE EXCEPTION 'Invoice yang dibatalkan tidak dapat diterima.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.invoice_items WHERE invoice_id = p_invoice_id AND tenant_id = p_tenant_id AND qty > 0) THEN
    RAISE EXCEPTION 'Invoice tidak memiliki item pembelian.';
  END IF;

  FOR v_item IN
    SELECT ii.id, ii.material_id, ii.qty, ii.unit_price
    FROM public.invoice_items ii
    WHERE ii.invoice_id = p_invoice_id AND ii.tenant_id = p_tenant_id AND ii.qty > 0
    ORDER BY ii.id
  LOOP
    SELECT * INTO v_material FROM public.materials
    WHERE id = v_item.material_id AND tenant_id = p_tenant_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Material % pada invoice tidak ditemukan.', v_item.material_id; END IF;

    v_result := public.atomic_record_purchase_location_wac(
      p_tenant_id,
      v_item.material_id,
      v_invoice.supplier_id,
      v_item.qty,
      v_material.unit,
      v_item.unit_price,
      v_date,
      COALESCE(v_invoice.location::text, 'CENTRAL'),
      v_user_id,
      'Penerimaan PO ' || COALESCE(v_invoice.invoice_no, p_invoice_id::text),
      NULL,
      'po-receipt:' || p_invoice_id::text || ':' || v_item.id::text
    );

    v_purchase_id := NULLIF(v_result->>'purchase_id', '')::bigint;
    IF v_purchase_id IS NULL THEN
      SELECT NULLIF(t.source_record_id, '')::bigint INTO v_purchase_id
      FROM public.transactions t
      WHERE t.tenant_id = p_tenant_id
        AND t.idempotency_key = 'purchase:po-receipt:' || p_invoice_id::text || ':' || v_item.id::text
      LIMIT 1;
    END IF;
    IF v_purchase_id IS NOT NULL THEN
      UPDATE public.purchase_entries SET invoice_id = p_invoice_id, supplier_id = v_invoice.supplier_id, updated_at = now()
      WHERE id = v_purchase_id AND tenant_id = p_tenant_id;
    END IF;
    v_processed := v_processed + 1;
  END LOOP;

  UPDATE public.invoices SET status = 'RECEIVED'::public.invoice_status,
    received_date = v_date, updated_at = now()
  WHERE id = p_invoice_id AND tenant_id = p_tenant_id;

  INSERT INTO public.audit_logs (tenant_id, user_id, action, description, table_name, record_id, new_data, is_system, created_at)
  VALUES (p_tenant_id, v_user_id, 'RECEIVE_PO_WAC', 'Penerimaan PO diposting atomik ke stok dan WAC per lokasi.',
    'invoices', p_invoice_id, jsonb_build_object('received_date', v_date, 'items_processed', v_processed,
    'location', COALESCE(v_invoice.location::text, 'CENTRAL')), false, now());

  RETURN jsonb_build_object('success', true, 'duplicate', false, 'invoice_id', p_invoice_id,
    'received_date', v_date, 'items_processed', v_processed, 'location', COALESCE(v_invoice.location::text, 'CENTRAL'));
END;
$function$;

CREATE OR REPLACE FUNCTION public.receive_purchase_order_v15(p_invoice_id bigint, p_tenant_id uuid, p_date date, p_proof jsonb, p_prices jsonb)
 RETURNS public.invoices
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
    IF NOT EXISTS (SELECT 1 FROM public.invoice_items WHERE invoice_id=p_invoice_id AND tenant_id=p_tenant_id AND qty>0) THEN
      RAISE EXCEPTION 'PO tidak memiliki item pembelian.';
    END IF;
    FOR v_line IN
      SELECT ii.id, ii.material_id, ii.qty, ii.unit_price, m.unit
      FROM public.invoice_items ii
      LEFT JOIN public.materials m ON m.id=ii.material_id AND m.tenant_id=p_tenant_id
      WHERE ii.invoice_id=p_invoice_id AND ii.tenant_id=p_tenant_id AND ii.qty>0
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
END $function$;
