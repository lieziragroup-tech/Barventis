BEGIN;

CREATE TABLE IF NOT EXISTS public.po_daily_counters_v17 (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  order_date date NOT NULL,
  last_number bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, order_date)
);
ALTER TABLE public.po_daily_counters_v17 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.po_daily_counters_v17 FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_purchase_order_v17(
  p_branch uuid, p_location public.stock_location, p_supplier text, p_workflow text,
  p_notes text, p_items jsonb
) RETURNS public.invoices
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_tenant uuid := public.bv2_auth_tenant_id();
  v_role text := public.internal_actor_role();
  v_branch uuid := public.bv2_auth_branch_id();
  v_date date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  v_prefix text := 'INV-' || to_char(v_date,'YYYYMMDD') || '-';
  v_number bigint;
  v_used bigint;
  v_total numeric;
  v_invoice public.invoices%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR v_branch IS NULL OR v_branch IS DISTINCT FROM p_branch
    OR NOT COALESCE(
      (v_role='head_bar' AND p_location::text='RESTO' AND p_workflow='REQUESTED')
      OR (v_role='purchasing' AND p_location::text='CENTRAL' AND p_workflow IN ('REQUESTED','ON_REVIEW')),false
    ) OR NOT EXISTS (
      SELECT 1 FROM public.branches WHERE id=v_branch AND tenant_id=v_tenant AND is_active IS NOT FALSE
    ) THEN
    RAISE EXCEPTION 'Pengajuan PO tidak diizinkan untuk peran, lokasi atau cabang ini.' USING ERRCODE='42501';
  END IF;

  IF nullif(trim(p_supplier),'') IS NULL OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Supplier dan daftar bahan PO wajib diisi.';
  END IF;
  IF jsonb_array_length(p_items)=0 OR EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_items) AS item(material_id bigint, qty numeric, unit_price numeric)
    LEFT JOIN public.materials m ON m.id=item.material_id AND m.tenant_id=v_tenant AND m.branch_id=v_branch
    WHERE m.id IS NULL OR m.is_active IS FALSE
      OR NOT COALESCE(item.qty > 0 AND item.qty < 'Infinity'::numeric
         AND item.unit_price >= 0 AND item.unit_price < 'Infinity'::numeric,false)
  ) THEN
    RAISE EXCEPTION 'Bahan, kuantitas atau harga PO tidak valid untuk cabang ini.';
  END IF;

  INSERT INTO public.po_daily_counters_v17(tenant_id,order_date)
    VALUES (v_tenant,v_date) ON CONFLICT DO NOTHING;
  SELECT last_number INTO v_number FROM public.po_daily_counters_v17
    WHERE tenant_id=v_tenant AND order_date=v_date FOR UPDATE;
  SELECT max(substring(invoice_no FROM char_length(v_prefix)+1)::bigint) INTO v_used
    FROM public.invoices WHERE tenant_id=v_tenant AND invoice_no LIKE v_prefix || '%'
      AND substring(invoice_no FROM char_length(v_prefix)+1) ~ '^[0-9]{1,18}$';
  v_number := greatest(v_number,COALESCE(v_used,0))+1;

  SELECT round(sum(qty*unit_price),2) INTO v_total
    FROM jsonb_to_recordset(p_items) AS item(qty numeric, unit_price numeric);
  INSERT INTO public.invoices(tenant_id,branch_id,invoice_no,supplier,date,total,status,location,notes,workflow_status,approval_status)
  VALUES(v_tenant,v_branch,v_prefix || lpad(v_number::text,greatest(3,length(v_number::text)),'0'),
    trim(p_supplier),v_date,v_total,'DRAFT',p_location,p_notes,p_workflow,p_workflow)
  RETURNING * INTO v_invoice;
  INSERT INTO public.invoice_items(invoice_id,tenant_id,branch_id,material_id,qty,unit_price)
  SELECT v_invoice.id,v_tenant,v_branch,material_id,qty,unit_price
    FROM jsonb_to_recordset(p_items) AS item(material_id bigint, qty numeric, unit_price numeric);

  UPDATE public.po_daily_counters_v17 SET last_number=v_number
    WHERE tenant_id=v_tenant AND order_date=v_date;
  RETURN v_invoice;
END $$;

REVOKE ALL ON FUNCTION public.create_purchase_order_v17(uuid,public.stock_location,text,text,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_purchase_order_v17(uuid,public.stock_location,text,text,text,jsonb) TO authenticated;

INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES ('po-receipts','po-receipts',false,6291456,ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT(id) DO UPDATE SET public=false,file_size_limit=EXCLUDED.file_size_limit,
  allowed_mime_types=EXCLUDED.allowed_mime_types;

-- Parse only application-issued keys; derive tenant and role from the caller.
CREATE OR REPLACE FUNCTION public.can_access_po_receipt_v17(p_name text,p_upload boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH actor AS (
    SELECT public.bv2_auth_tenant_id() AS tenant_id,
      public.bv2_auth_branch_id() AS branch_id, public.internal_actor_role() AS role
  )
  SELECT EXISTS (
    SELECT 1 FROM actor a JOIN public.invoices i ON i.tenant_id=a.tenant_id
    WHERE auth.uid() IS NOT NULL
      AND p_name ~ '^[a-f0-9-]{36}/[0-9]{1,19}/[a-f0-9-]{36}/(goods|delivery_note)/[a-f0-9-]{36}\.(jpg|png|webp)$'
      AND split_part(p_name,'/',1)=a.tenant_id::text
      AND split_part(p_name,'/',2)=i.id::text
      AND (
        (i.location::text='CENTRAL' AND a.role='central'
          AND a.branch_id=public.active_central_warehouse_v16(a.tenant_id))
        OR (i.location::text='RESTO' AND a.role IN ('head_bar','bar') AND i.branch_id=a.branch_id)
        OR (NOT p_upload AND a.role IN ('owner','purchasing'))
      )
      AND (NOT p_upload OR (
        i.status::text IN ('DRAFT','SENT')
        AND upper(COALESCE(i.workflow_status,i.approval_status,'')) IN ('ON_CHECKED','IN_ORDER','APPROVED','ARRIVED','SENT')
      ))
  )
$$;

REVOKE ALL ON FUNCTION public.can_access_po_receipt_v17(text,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_po_receipt_v17(text,boolean) TO authenticated;

DROP POLICY IF EXISTS po_receipts_scope_v17 ON storage.objects;
CREATE POLICY po_receipts_scope_v17 ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
USING (bucket_id<>'po-receipts' OR public.can_access_po_receipt_v17(name,false))
WITH CHECK (bucket_id<>'po-receipts' OR (
  split_part(name,'/',3)=auth.uid()::text AND public.can_access_po_receipt_v17(name,true)
));
DROP POLICY IF EXISTS po_receipts_no_update_v17 ON storage.objects;
CREATE POLICY po_receipts_no_update_v17 ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated
USING (bucket_id<>'po-receipts') WITH CHECK (bucket_id<>'po-receipts');
DROP POLICY IF EXISTS po_receipts_no_delete_v17 ON storage.objects;
CREATE POLICY po_receipts_no_delete_v17 ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated
USING (bucket_id<>'po-receipts');
DROP POLICY IF EXISTS po_receipts_no_anon_v17 ON storage.objects;
CREATE POLICY po_receipts_no_anon_v17 ON storage.objects AS RESTRICTIVE FOR ALL TO anon
USING (bucket_id<>'po-receipts') WITH CHECK (bucket_id<>'po-receipts');
DROP POLICY IF EXISTS po_receipts_insert_v17 ON storage.objects;
CREATE POLICY po_receipts_insert_v17 ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id='po-receipts' AND public.can_access_po_receipt_v17(name,true));
DROP POLICY IF EXISTS po_receipts_read_v17 ON storage.objects;
CREATE POLICY po_receipts_read_v17 ON storage.objects FOR SELECT TO authenticated
USING (bucket_id='po-receipts' AND public.can_access_po_receipt_v17(name,false));

-- Reject forged, missing or swapped private references at the write boundary.
CREATE OR REPLACE FUNCTION public.validate_po_receipt_ref_v17(p_ref text,p_invoice_id bigint,p_kind text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_name text;
BEGIN
  IF p_ref IS NULL OR auth.uid() IS NULL THEN RETURN; END IF;
  IF p_ref NOT LIKE 'po-receipts/%' THEN
    RAISE EXCEPTION 'Unggah foto PO baru melalui penyimpanan bukti PO.' USING ERRCODE='42501';
  END IF;
  v_name := substr(p_ref,length('po-receipts/')+1);
  IF split_part(v_name,'/',2)<>p_invoice_id::text OR split_part(v_name,'/',4)<>p_kind
    OR NOT public.can_access_po_receipt_v17(v_name,true)
    OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id='po-receipts' AND name=v_name) THEN
    RAISE EXCEPTION 'Bukti penerimaan PO belum diunggah atau tidak sesuai dengan PO ini.' USING ERRCODE='42501';
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.validate_po_receipt_ref_v17(text,bigint,text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.guard_po_receipt_ref_v17()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF auth.uid() IS NOT NULL AND (NEW.receipt_photo_url IS NOT NULL OR NEW.delivery_note_photo_url IS NOT NULL) THEN
      RAISE EXCEPTION 'Foto PO baru hanya dapat ditambahkan pada tahap penerimaan.' USING ERRCODE='42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.receipt_photo_url IS DISTINCT FROM OLD.receipt_photo_url
    OR (NEW.status::text='RECEIVED' AND OLD.status::text IS DISTINCT FROM 'RECEIVED'
      AND NEW.receipt_photo_url LIKE 'po-receipts/%') THEN
    PERFORM public.validate_po_receipt_ref_v17(NEW.receipt_photo_url,NEW.id,'goods');
  END IF;
  IF NEW.delivery_note_photo_url IS DISTINCT FROM OLD.delivery_note_photo_url THEN
    PERFORM public.validate_po_receipt_ref_v17(NEW.delivery_note_photo_url,NEW.id,'delivery_note');
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.guard_po_receipt_ref_v17() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS validate_po_receipt_ref_v17 ON public.invoices;
CREATE TRIGGER validate_po_receipt_ref_v17
BEFORE INSERT OR UPDATE OF receipt_photo_url,delivery_note_photo_url,status ON public.invoices
FOR EACH ROW EXECUTE FUNCTION public.guard_po_receipt_ref_v17();

-- Keep the v16 entry point for earlier clients while persisting new checklist evidence atomically.
CREATE OR REPLACE FUNCTION public.check_central_purchase_order_v17(
  p_invoice_id bigint,p_workflow text,p_notes text,p_proof text,
  p_delivery_note_photo text,p_delivery_note_no text,p_items jsonb,p_rejection_reason text
) RETURNS public.invoices
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_invoice public.invoices%ROWTYPE;
BEGIN
  v_invoice := public.check_central_purchase_order_v16(
    p_invoice_id,p_workflow,p_notes,p_proof,p_items,p_rejection_reason
  );
  IF p_workflow='ON_CHECKED' AND (p_delivery_note_photo IS NOT NULL OR p_delivery_note_no IS NOT NULL) THEN
    UPDATE public.invoices
      SET delivery_note_photo_url=COALESCE(p_delivery_note_photo,delivery_note_photo_url),
          delivery_note_no=COALESCE(p_delivery_note_no,delivery_note_no)
      WHERE id=v_invoice.id RETURNING * INTO v_invoice;
  END IF;
  RETURN v_invoice;
END $$;

REVOKE ALL ON FUNCTION public.check_central_purchase_order_v17(bigint,text,text,text,text,text,jsonb,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_central_purchase_order_v17(bigint,text,text,text,text,text,jsonb,text) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
