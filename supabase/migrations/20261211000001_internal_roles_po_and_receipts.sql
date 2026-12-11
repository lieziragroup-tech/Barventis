ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'Head Bar';

BEGIN;

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS sub_role text;
UPDATE public.users SET role = 'Purchasing', sub_role = 'PURCHASING'
WHERE lower(trim(role::text)) = 'finance';

CREATE OR REPLACE FUNCTION public.internal_actor_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN lower(trim(role::text)) IN ('super admin', 'superadmin', 'super_admin') THEN 'superadmin'
    WHEN lower(trim(role::text)) IN ('owner', 'admin', 'admin / owner', 'admin  owner') THEN 'owner'
    WHEN lower(trim(role::text)) = 'head bar' OR
      (lower(trim(role::text)) IN ('bar', 'barista') AND replace(lower(trim(sub_role)), '_', ' ') = 'head bar') THEN 'head_bar'
    WHEN lower(trim(role::text)) IN ('bar', 'barista', 'rekan bar') THEN 'bar'
    WHEN lower(trim(role::text)) IN ('central', 'purchasing') THEN lower(trim(role::text))
  END
  FROM public.users WHERE id = auth.uid()
$$;

ALTER TABLE public.inter_branch_transfers
  ADD COLUMN IF NOT EXISTS receiver_name text,
  ADD COLUMN IF NOT EXISTS receipt_photo_url text;
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS workflow_status text,
  ADD COLUMN IF NOT EXISTS approval_status text DEFAULT 'REQUESTED',
  ADD COLUMN IF NOT EXISTS actual_receipt_total numeric,
  ADD COLUMN IF NOT EXISTS price_adjusted_on_receipt boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS delivery_note_no text,
  ADD COLUMN IF NOT EXISTS delivery_note_photo_url text,
  ADD COLUMN IF NOT EXISTS receipt_actor_id uuid,
  ADD COLUMN IF NOT EXISTS receipt_actor_name text,
  ADD COLUMN IF NOT EXISTS receipt_actor_at timestamptz;

CREATE OR REPLACE FUNCTION public.guard_operational_role_write()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_actor public.users%ROWTYPE;
  v_role text := public.internal_actor_role();
  v_next text;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO v_actor FROM public.users WHERE id = auth.uid();
  IF NEW.tenant_id IS DISTINCT FROM v_actor.tenant_id OR v_role IS NULL THEN
    RAISE EXCEPTION 'Akses operasional ditolak.' USING ERRCODE = '42501';
  END IF;

  IF TG_TABLE_NAME = 'transactions' THEN
    IF TG_OP='UPDATE' AND current_user NOT IN ('anon','authenticated') AND OLD.type='TRANSFER_REQUEST'
      AND NEW.type=OLD.type AND COALESCE(NEW.is_reversed,false)
      AND ROW(NEW.tenant_id,NEW.branch_id,NEW.material_id,NEW.qty) IS NOT DISTINCT FROM
          ROW(OLD.tenant_id,OLD.branch_id,OLD.material_id,OLD.qty) THEN RETURN NEW; END IF;
    IF NEW.type::text = 'TRANSFER_REQUEST' THEN
      IF TG_OP = 'UPDATE' AND OLD.type IS DISTINCT FROM NEW.type THEN
        RAISE EXCEPTION 'Jenis transaksi tidak dapat diubah menjadi permintaan.' USING ERRCODE = '42501';
      END IF;
      IF v_role <> 'head_bar' OR v_actor.branch_id IS NULL OR NEW.branch_id IS DISTINCT FROM v_actor.branch_id THEN
        RAISE EXCEPTION 'Permintaan barang hanya dapat diajukan Head Bar untuk cabangnya.' USING ERRCODE = '42501';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM public.materials m WHERE m.id=NEW.material_id
        AND m.tenant_id=NEW.tenant_id AND m.branch_id=NEW.branch_id)
        OR NEW.location::text IS DISTINCT FROM 'RESTO' OR NEW.qty IS NULL OR NEW.qty <= 0
        OR NEW.qty='NaN'::numeric OR abs(NEW.qty)='Infinity'::numeric THEN
        RAISE EXCEPTION 'Bahan, tujuan, atau jumlah permintaan tidak valid.';
      END IF;
      NEW.created_by := v_actor.id;
    ELSIF TG_OP = 'UPDATE' AND OLD.type::text = 'TRANSFER_REQUEST' AND v_role NOT IN ('central','head_bar') THEN
      RAISE EXCEPTION 'Pemrosesan permintaan barang ditolak.' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'inter_branch_transfers' THEN
    IF current_user NOT IN ('anon', 'authenticated') AND TG_OP = 'UPDATE'
      AND OLD.status::text = 'DISPATCHED' AND NEW.status::text IN ('RECEIVED','VARIANCE_FLAGGED') THEN RETURN NEW; END IF;
    IF TG_OP = 'INSERT' THEN
      IF v_role <> 'central' OR NEW.from_branch_id IS DISTINCT FROM v_actor.branch_id
        OR NOT EXISTS (SELECT 1 FROM public.branches b WHERE b.id = NEW.from_branch_id AND b.is_central AND b.tenant_id = NEW.tenant_id)
        OR NOT EXISTS (SELECT 1 FROM public.branches b WHERE b.id = NEW.to_branch_id AND NOT b.is_central AND b.tenant_id = NEW.tenant_id)
        OR NEW.status::text IS DISTINCT FROM 'DRAFT' THEN
        RAISE EXCEPTION 'Pengiriman dari Central ke cabang tujuan ditolak.' USING ERRCODE = '42501';
      END IF;
      NEW.dispatcher_id := v_actor.id;
    ELSE
      IF ROW(NEW.tenant_id, NEW.from_branch_id, NEW.to_branch_id) IS DISTINCT FROM
         ROW(OLD.tenant_id, OLD.from_branch_id, OLD.to_branch_id) THEN
        RAISE EXCEPTION 'Rute kiriman tidak dapat diganti.' USING ERRCODE = '42501';
      END IF;
      IF OLD.status::text = 'DRAFT' AND NEW.status::text = 'DISPATCHED' THEN
        IF current_user IN ('anon','authenticated') OR v_role <> 'central' OR OLD.from_branch_id IS DISTINCT FROM v_actor.branch_id THEN
          RAISE EXCEPTION 'Pengiriman hanya dapat diselesaikan Central.' USING ERRCODE = '42501';
        END IF;
        NEW.dispatcher_id := v_actor.id;
        NEW.dispatched_at := now();
      ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
        RAISE EXCEPTION 'Gunakan RPC penerimaan barang.' USING ERRCODE = '42501';
      END IF;
      NEW.receiver_id := OLD.receiver_id;
      NEW.receiver_name := OLD.receiver_name;
      NEW.receipt_photo_url := OLD.receipt_photo_url;
      NEW.received_at := OLD.received_at;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NOT ((v_role = 'head_bar' AND NEW.branch_id = v_actor.branch_id AND NEW.location::text = 'RESTO')
       OR (v_role = 'purchasing' AND NEW.location::text = 'CENTRAL')) THEN
      RAISE EXCEPTION 'Pengajuan PO cabang hanya untuk Head Bar cabang terkait.' USING ERRCODE = '42501';
    END IF;
    IF NEW.status::text IS DISTINCT FROM 'DRAFT' OR
      (v_role='head_bar' AND upper(COALESCE(NEW.workflow_status, NEW.approval_status,'')) <> 'REQUESTED') OR
      (v_role='purchasing' AND upper(COALESCE(NEW.workflow_status, NEW.approval_status,'')) NOT IN ('ON_REVIEW','REQUESTED','')) THEN
      RAISE EXCEPTION 'Status awal PO tidak valid.';
    END IF;
    NEW.request_actor_id := v_actor.id;
    RETURN NEW;
  END IF;

  IF ROW(NEW.tenant_id, NEW.branch_id, NEW.location) IS DISTINCT FROM ROW(OLD.tenant_id, OLD.branch_id, OLD.location)
     OR (v_role IN ('head_bar','bar') AND OLD.branch_id IS DISTINCT FROM v_actor.branch_id)
     OR (v_role = 'central' AND OLD.location::text <> 'CENTRAL')
     OR v_role NOT IN ('owner','purchasing','head_bar','bar','central') THEN
    RAISE EXCEPTION 'Akses PO ditolak.' USING ERRCODE = '42501';
  END IF;
  v_next := upper(COALESCE(NEW.workflow_status, NEW.approval_status, ''));
  IF NEW.supplier IS DISTINCT FROM OLD.supplier AND v_role <> 'purchasing' THEN
    RAISE EXCEPTION 'Supplier PO hanya dapat diubah oleh Purchasing.' USING ERRCODE='42501';
  END IF;
  IF v_next IS DISTINCT FROM upper(COALESCE(OLD.workflow_status, OLD.approval_status, '')) THEN
    IF v_next IN ('ON_REVIEW','VALIDATION_SUPPLIER','IN_ORDER') AND v_role <> 'purchasing' THEN
      RAISE EXCEPTION 'Status pembelian hanya dapat diproses Purchasing.' USING ERRCODE='42501';
    END IF;
    IF v_next IN ('ON_CHECKED','ARRIVED','REJECTED') AND NOT COALESCE(
      (OLD.location::text='CENTRAL' AND v_role='central') OR
      (OLD.location::text='RESTO' AND v_role IN ('head_bar','bar') AND OLD.branch_id=v_actor.branch_id),false
    ) THEN
      RAISE EXCEPTION 'Status pemeriksaan hanya dapat diproses penerima.' USING ERRCODE='42501';
    END IF;
    IF upper(COALESCE(OLD.workflow_status, OLD.approval_status, '')) IN ('COMPLETED','CLOSED_REJECTED') THEN
      RAISE EXCEPTION 'PO sudah ditutup.';
    END IF;
  END IF;
  IF v_next IN ('COMPLETED','CLOSED_REJECTED') AND
      ROW(NEW.workflow_status, NEW.approval_status) IS DISTINCT FROM ROW(OLD.workflow_status, OLD.approval_status) THEN
    IF v_role <> 'purchasing' OR
       (v_next = 'COMPLETED' AND (OLD.status::text IS DISTINCT FROM 'RECEIVED' OR
         upper(COALESCE(OLD.workflow_status, OLD.approval_status, '')) <> 'ACCEPTED')) OR
       (v_next = 'CLOSED_REJECTED' AND upper(COALESCE(OLD.workflow_status, OLD.approval_status, '')) <> 'REJECTED') THEN
      RAISE EXCEPTION 'Penutupan PO hanya untuk Purchasing setelah keputusan penerimaan.' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF v_next = 'ACCEPTED' AND OLD.status::text IS DISTINCT FROM 'RECEIVED'
     AND NEW.status::text IS DISTINCT FROM 'RECEIVED' THEN
    RAISE EXCEPTION 'Gunakan RPC penerimaan PO.' USING ERRCODE = '42501';
  END IF;
  IF NEW.status::text = 'RECEIVED' AND OLD.status::text IS DISTINCT FROM 'RECEIVED' THEN
    IF current_user IN ('anon','authenticated') THEN
      RAISE EXCEPTION 'Gunakan RPC penerimaan PO.' USING ERRCODE = '42501';
    END IF;
    IF NOT ((OLD.location::text = 'CENTRAL' AND v_role = 'central') OR
       (OLD.location::text = 'RESTO' AND v_role IN ('head_bar','bar') AND OLD.branch_id = v_actor.branch_id)) THEN
      RAISE EXCEPTION 'Penerima PO tidak berwenang untuk lokasi ini.' USING ERRCODE = '42501';
    END IF;
    IF nullif(trim(NEW.receipt_photo_url), '') IS NULL THEN RAISE EXCEPTION 'Bukti penerimaan PO wajib diisi.'; END IF;
    NEW.receipt_actor_id := v_actor.id;
    NEW.receipt_actor_name := v_actor.name;
    NEW.receipt_actor_at := now();
  ELSE
    NEW.receipt_actor_id := OLD.receipt_actor_id;
    NEW.receipt_actor_name := OLD.receipt_actor_name;
    NEW.receipt_actor_at := OLD.receipt_actor_at;
  END IF;
  NEW.request_actor_id := OLD.request_actor_id;
  RETURN NEW;
END $$;

ALTER TABLE public.invoices ADD COLUMN IF NOT EXISTS request_actor_id uuid;
CREATE TRIGGER internal_transfer_request_insert BEFORE INSERT ON public.transactions
FOR EACH ROW WHEN (NEW.type = 'TRANSFER_REQUEST') EXECUTE FUNCTION public.guard_operational_role_write();
CREATE TRIGGER internal_transfer_request_update BEFORE UPDATE ON public.transactions
FOR EACH ROW WHEN (OLD.type = 'TRANSFER_REQUEST' OR NEW.type = 'TRANSFER_REQUEST') EXECUTE FUNCTION public.guard_operational_role_write();
CREATE TRIGGER internal_dispatch_write BEFORE INSERT OR UPDATE ON public.inter_branch_transfers
FOR EACH ROW EXECUTE FUNCTION public.guard_operational_role_write();
CREATE TRIGGER internal_po_write BEFORE INSERT OR UPDATE ON public.invoices
FOR EACH ROW EXECUTE FUNCTION public.guard_operational_role_write();

-- The receipt RPC is the only application path that can update acceptance and stock together.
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
    INSERT INTO public.transactions (tenant_id,branch_id,date,material_id,type,location,qty,amount,created_by,notes,source_module,source_record_id,idempotency_key)
    VALUES (v_header.tenant_id,v_header.to_branch_id,(now() AT TIME ZONE 'Asia/Jakarta')::date,v_destination,'IN','RESTO',v_qty,
      round(v_qty * COALESCE(v_source.new_price,v_source.price,0)),v_actor.id,'Terima Antar Cabang (' || v_header.transfer_number || ')',
      'inter_branch_receipt',v_item.id::text,'inter-branch-receipt:' || v_item.id::text);
  END LOOP;
  v_status := CASE WHEN v_variance THEN 'VARIANCE_FLAGGED' ELSE 'RECEIVED' END;
  UPDATE public.inter_branch_transfers SET status = v_status, receiver_id = v_actor.id, receiver_name = v_actor.name,
    receipt_photo_url = p_proof, received_at = now()
  WHERE id = p_transfer_id RETURNING * INTO v_header;
  RETURN v_header;
END $$;

INSERT INTO storage.buckets (id,name,public) VALUES ('branch-receipts','branch-receipts',false)
ON CONFLICT (id) DO UPDATE SET public=false;
CREATE POLICY internal_branch_receipt_upload ON storage.objects FOR INSERT TO authenticated WITH CHECK (
  bucket_id='branch-receipts' AND public.internal_actor_role() IN ('bar','head_bar')
  AND split_part(name,'/',1)=public.bv2_auth_tenant_id()::text
  AND split_part(name,'/',2)=public.bv2_auth_branch_id()::text
  AND split_part(name,'/',4)=auth.uid()::text
);
CREATE POLICY internal_branch_receipt_read ON storage.objects FOR SELECT TO authenticated USING (
  bucket_id='branch-receipts' AND split_part(name,'/',1)=public.bv2_auth_tenant_id()::text
  AND (public.internal_actor_role() IN ('owner','central','purchasing')
      OR (public.internal_actor_role() IN ('bar','head_bar') AND split_part(name,'/',2)=public.bv2_auth_branch_id()::text))
);

CREATE OR REPLACE FUNCTION public.receive_purchase_order_v15(p_invoice_id bigint,p_tenant_id uuid,p_date date,p_proof jsonb,p_prices jsonb)
RETURNS public.invoices
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_invoice public.invoices%ROWTYPE;
  v_role text := public.internal_actor_role();
  v_item jsonb;
  v_price numeric;
  v_item_id bigint;
BEGIN
  SELECT * INTO v_invoice FROM public.invoices WHERE id=p_invoice_id AND tenant_id=p_tenant_id FOR UPDATE;
  IF NOT FOUND OR auth.uid() IS NULL OR p_tenant_id IS DISTINCT FROM public.bv2_auth_tenant_id()
    OR NOT COALESCE((v_invoice.location::text='CENTRAL' AND v_role='central') OR
       (v_invoice.location::text='RESTO' AND v_role IN ('bar','head_bar') AND v_invoice.branch_id=public.bv2_auth_branch_id()),false) THEN
    RAISE EXCEPTION 'Penerima PO tidak berwenang untuk lokasi ini.' USING ERRCODE='42501';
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

  PERFORM public.atomic_receive_invoice_wac_v3(p_invoice_id,p_tenant_id,auth.uid(),p_date);
  UPDATE public.invoices SET workflow_status='ACCEPTED', approval_status='ACCEPTED'
  WHERE id=p_invoice_id RETURNING * INTO v_invoice;
  RETURN v_invoice;
END $$;

REVOKE EXECUTE ON FUNCTION public.atomic_receive_invoice_wac_v3(bigint,uuid,uuid,date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.receive_purchase_order_v15(bigint,uuid,date,jsonb,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.receive_purchase_order_v15(bigint,uuid,date,jsonb,jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.receive_branch_shipment_v15(uuid,jsonb,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.receive_branch_shipment_v15(uuid,jsonb,text) TO authenticated;
CREATE OR REPLACE FUNCTION public.finish_purchase_order_v15(p_invoice_id bigint)
RETURNS public.invoices LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_invoice public.invoices%ROWTYPE;
  v_current text;
  v_next text;
BEGIN
  IF auth.uid() IS NULL OR public.internal_actor_role() IS DISTINCT FROM 'purchasing' THEN
    RAISE EXCEPTION 'Penutupan PO hanya untuk Purchasing.' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_invoice FROM public.invoices
  WHERE id=p_invoice_id AND tenant_id=public.bv2_auth_tenant_id() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PO tidak ditemukan.' USING ERRCODE='42501'; END IF;
  v_current := upper(COALESCE(v_invoice.workflow_status,v_invoice.approval_status,''));
  IF v_current IN ('COMPLETED','CLOSED_REJECTED') THEN RETURN v_invoice; END IF;
  v_next := CASE
    WHEN v_invoice.status::text='RECEIVED' AND v_current='ACCEPTED' THEN 'COMPLETED'
    WHEN v_current='REJECTED' THEN 'CLOSED_REJECTED'
  END;
  IF v_next IS NULL THEN RAISE EXCEPTION 'Keputusan penerimaan PO belum tersedia.'; END IF;
  UPDATE public.invoices SET workflow_status=v_next,approval_status=v_next,updated_at=now()
  WHERE id=p_invoice_id RETURNING * INTO v_invoice;
  RETURN v_invoice;
END $$;
REVOKE ALL ON FUNCTION public.finish_purchase_order_v15(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finish_purchase_order_v15(bigint) TO authenticated;

ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
CREATE POLICY internal_po_read ON public.invoices FOR SELECT TO authenticated USING (tenant_id=public.bv2_auth_tenant_id());
CREATE POLICY internal_po_team_review ON public.invoices FOR UPDATE TO authenticated
USING (tenant_id=public.bv2_auth_tenant_id() AND
  (public.internal_actor_role()='purchasing' OR (public.internal_actor_role()='central' AND location::text='CENTRAL')))
WITH CHECK (tenant_id=public.bv2_auth_tenant_id() AND
  (public.internal_actor_role()='purchasing' OR (public.internal_actor_role()='central' AND location::text='CENTRAL')));
CREATE POLICY internal_po_scope ON public.invoices AS RESTRICTIVE FOR SELECT TO authenticated USING (
  tenant_id=public.bv2_auth_tenant_id() AND (
    public.internal_actor_role() IN ('owner','purchasing')
    OR (public.internal_actor_role()='central' AND location::text='CENTRAL')
    OR (public.internal_actor_role() IN ('bar','head_bar') AND branch_id=public.bv2_auth_branch_id() AND location::text='RESTO')
  )
);
ALTER TABLE public.inter_branch_transfers ENABLE ROW LEVEL SECURITY;
CREATE POLICY internal_shipment_scope ON public.inter_branch_transfers AS RESTRICTIVE FOR SELECT TO authenticated USING (
  tenant_id=public.bv2_auth_tenant_id() AND (
    public.internal_actor_role() IN ('owner','purchasing')
    OR (public.internal_actor_role()='central' AND from_branch_id=public.bv2_auth_branch_id())
    OR (public.internal_actor_role() IN ('bar','head_bar') AND to_branch_id=public.bv2_auth_branch_id())
  )
);
CREATE POLICY internal_shipment_read ON public.inter_branch_transfers FOR SELECT TO authenticated USING (tenant_id=public.bv2_auth_tenant_id());
CREATE POLICY internal_shipment_central_write ON public.inter_branch_transfers FOR ALL TO authenticated USING (
  public.internal_actor_role()='central' AND from_branch_id=public.bv2_auth_branch_id() AND tenant_id=public.bv2_auth_tenant_id()
) WITH CHECK (
  public.internal_actor_role()='central' AND from_branch_id=public.bv2_auth_branch_id() AND tenant_id=public.bv2_auth_tenant_id()
);
ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY internal_po_items_scope ON public.invoice_items AS RESTRICTIVE FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.invoices h WHERE h.id=invoice_id)
);
ALTER TABLE public.inter_branch_transfer_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY internal_transfer_item_read ON public.inter_branch_transfer_items FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.inter_branch_transfers h WHERE h.id=transfer_id)
);
CREATE POLICY internal_transfer_item_scope ON public.inter_branch_transfer_items AS RESTRICTIVE FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.inter_branch_transfers h WHERE h.id=transfer_id)
);
CREATE POLICY internal_transfer_item_central_write ON public.inter_branch_transfer_items FOR INSERT TO authenticated WITH CHECK (
  public.internal_actor_role()='central' AND EXISTS (SELECT 1 FROM public.inter_branch_transfers h
    WHERE h.id=transfer_id AND h.from_branch_id=public.bv2_auth_branch_id() AND h.status::text='DRAFT')
);
CREATE POLICY internal_transfer_item_write_scope ON public.inter_branch_transfer_items AS RESTRICTIVE FOR ALL TO authenticated USING (
  EXISTS (SELECT 1 FROM public.inter_branch_transfers h WHERE h.id=transfer_id)
) WITH CHECK (
  public.internal_actor_role()='central' AND EXISTS (SELECT 1 FROM public.inter_branch_transfers h
    WHERE h.id=transfer_id AND h.from_branch_id=public.bv2_auth_branch_id() AND h.status::text='DRAFT')
);
ALTER TABLE public.inter_branch_transfers ADD COLUMN IF NOT EXISTS request_transaction_id bigint;
CREATE UNIQUE INDEX IF NOT EXISTS internal_transfer_request_once ON public.inter_branch_transfers(request_transaction_id);

CREATE OR REPLACE FUNCTION public.dispatch_branch_shipment_v15(
  p_from uuid, p_to uuid, p_items jsonb, p_notes text, p_request bigint DEFAULT NULL
) RETURNS public.inter_branch_transfers
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor public.users%ROWTYPE;
  v_request public.transactions%ROWTYPE;
  v_original public.materials%ROWTYPE;
  v_header public.inter_branch_transfers%ROWTYPE;
  v_item jsonb;
  v_material bigint;
  v_qty numeric;
  v_price numeric;
BEGIN
  SELECT * INTO v_actor FROM public.users WHERE id=auth.uid();
  IF auth.uid() IS NULL OR public.internal_actor_role() IS DISTINCT FROM 'central'
    OR p_from IS DISTINCT FROM v_actor.branch_id OR NOT EXISTS (
      SELECT 1 FROM public.branches WHERE id=p_from AND tenant_id=v_actor.tenant_id AND is_central
    ) THEN RAISE EXCEPTION 'Pengiriman hanya oleh Central.' USING ERRCODE='42501'; END IF;
  IF p_request IS NOT NULL THEN
    SELECT * INTO v_request FROM public.transactions WHERE id=p_request AND tenant_id=v_actor.tenant_id
      AND type='TRANSFER_REQUEST' AND NOT COALESCE(is_reversed,false) FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Permintaan tidak ditemukan.'; END IF;
    SELECT * INTO v_header FROM public.inter_branch_transfers WHERE request_transaction_id=p_request;
    IF FOUND THEN RETURN v_header; END IF;
    p_to := v_request.branch_id;
    SELECT * INTO STRICT v_original FROM public.materials WHERE id=v_request.material_id AND tenant_id=v_actor.tenant_id;
    SELECT id INTO v_material FROM public.materials WHERE tenant_id=v_actor.tenant_id AND branch_id=p_from
      AND ((nullif(trim(v_original.item_code),'') IS NOT NULL AND lower(trim(item_code))=lower(trim(v_original.item_code)))
           OR lower(trim(name))=lower(trim(v_original.name)))
      ORDER BY (nullif(trim(v_original.item_code),'') IS NOT NULL AND lower(trim(item_code))=lower(trim(v_original.item_code))) DESC NULLS LAST,id LIMIT 1;
    IF NOT FOUND THEN RAISE EXCEPTION 'Barang permintaan belum tersedia di master Central.'; END IF;
    p_items := jsonb_build_array(jsonb_build_object('material_id',v_material,'qty',v_request.qty));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.branches WHERE id=p_to AND tenant_id=v_actor.tenant_id AND NOT is_central) THEN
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
    WHERE id=v_material AND tenant_id=v_actor.tenant_id AND branch_id=p_from AND qty_central>=v_qty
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

CREATE OR REPLACE FUNCTION public.cancel_branch_request_v15(p_request bigint,p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_request public.transactions%ROWTYPE;
  v_role text := public.internal_actor_role();
BEGIN
  SELECT * INTO v_request FROM public.transactions WHERE id=p_request AND tenant_id=public.bv2_auth_tenant_id()
    AND type='TRANSFER_REQUEST' FOR UPDATE;
  IF NOT FOUND OR NOT COALESCE(v_role='central' OR
    (v_role='head_bar' AND v_request.branch_id=public.bv2_auth_branch_id()),false) THEN
    RAISE EXCEPTION 'Pembatalan permintaan ditolak.' USING ERRCODE='42501';
  END IF;
  IF EXISTS(SELECT 1 FROM public.inter_branch_transfers WHERE request_transaction_id=p_request) THEN
    RAISE EXCEPTION 'Permintaan sudah dikirim.';
  END IF;
  UPDATE public.transactions SET is_reversed=true,notes=concat_ws(' ',notes,'[Dibatalkan]',nullif(trim(p_reason),''))
  WHERE id=p_request AND NOT COALESCE(is_reversed,false);
END $$;
REVOKE ALL ON FUNCTION public.cancel_branch_request_v15(bigint,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_branch_request_v15(bigint,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_pending_branch_requests_v15()
RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT to_jsonb(t) || jsonb_build_object('materials',jsonb_build_object(
    'id',m.id,'name',m.name,'sku',m.sku,'unit',m.unit,'qty_resto',m.qty_resto,'qty_central',m.qty_central))
  FROM public.transactions t JOIN public.materials m ON m.id=t.material_id AND m.tenant_id=t.tenant_id
  WHERE t.tenant_id=public.bv2_auth_tenant_id() AND t.type='TRANSFER_REQUEST' AND NOT COALESCE(t.is_reversed,false)
    AND (public.internal_actor_role()='central' OR
      (public.internal_actor_role()='head_bar' AND t.branch_id=public.bv2_auth_branch_id()))
    AND NOT EXISTS (SELECT 1 FROM public.inter_branch_transfers h WHERE h.request_transaction_id=t.id)
    AND NOT EXISTS (SELECT 1 FROM public.transactions r WHERE r.tenant_id=t.tenant_id AND r.type='TRANSFER'
      AND position('[REQ_ID:'||t.id::text||']' in COALESCE(r.notes,''))>0)
  ORDER BY t.id DESC
$$;

REVOKE ALL ON FUNCTION public.dispatch_branch_shipment_v15(uuid,uuid,jsonb,text,bigint), public.list_pending_branch_requests_v15() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dispatch_branch_shipment_v15(uuid,uuid,jsonb,text,bigint), public.list_pending_branch_requests_v15() TO authenticated;

DO $$
BEGIN
  IF to_regclass('public.berita_acara_documents') IS NULL THEN RETURN; END IF;
  ALTER TABLE public.berita_acara_documents ENABLE ROW LEVEL SECURITY;
  CREATE POLICY internal_bar_report_read ON public.berita_acara_documents FOR SELECT TO authenticated USING (
    tenant_id=public.bv2_auth_tenant_id() AND (public.internal_actor_role()='owner' OR
      (public.internal_actor_role()='head_bar' AND branch_id=public.bv2_auth_branch_id()))
  );
  CREATE POLICY internal_bar_report_scope ON public.berita_acara_documents AS RESTRICTIVE FOR ALL TO authenticated USING (
    tenant_id=public.bv2_auth_tenant_id() AND (public.internal_actor_role()='owner' OR
      (public.internal_actor_role()='head_bar' AND branch_id=public.bv2_auth_branch_id()))
  ) WITH CHECK (
    tenant_id=public.bv2_auth_tenant_id() AND (
      public.internal_actor_role()='owner' OR
      (public.internal_actor_role()='head_bar' AND branch_id=public.bv2_auth_branch_id()
        AND created_by=auth.uid() AND status IN ('DRAFT','SUBMITTED'))
    )
  );
  CREATE POLICY internal_bar_report_submit ON public.berita_acara_documents FOR INSERT TO authenticated WITH CHECK (
    public.internal_actor_role()='head_bar' AND branch_id=public.bv2_auth_branch_id()
  );
  CREATE POLICY internal_bar_report_update ON public.berita_acara_documents FOR UPDATE TO authenticated USING (
    public.internal_actor_role()='owner' OR
      (public.internal_actor_role()='head_bar' AND status IN ('DRAFT','SUBMITTED','REJECTED'))
  );
  CREATE POLICY internal_bar_report_insert_scope ON public.berita_acara_documents AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (
    public.internal_actor_role()='head_bar' AND created_by=auth.uid() AND status IN ('DRAFT','SUBMITTED')
  );
  CREATE POLICY internal_bar_report_delete_scope ON public.berita_acara_documents AS RESTRICTIVE FOR DELETE TO authenticated USING (false);
END $$;
COMMIT;
