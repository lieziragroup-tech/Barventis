-- 22 Des 2026 - F-23 (disebut "F-22" pada WBS v29 milik Codex): pembelian tidak boleh menimpa harga master.
--
-- Catatan asal: migrasi ini sudah diterapkan langsung ke Supabase live lewat konsol dengan nama
-- "preserve_master_price_on_purchase" (tercatat sebagai versi 20261220092455 pada
-- supabase_migrations.schema_migrations; pola cap waktu yang sama dengan migrasi 19-22 Des lain).
-- Berkas ini disusun ulang dari definisi fungsi live (pg_get_functiondef) supaya repo sama dengan
-- database dan bisa dipasang ulang. CREATE OR REPLACE bersifat idempoten; hak akses fungsi tidak berubah.
--
-- Perubahan terhadap versi sebelumnya (v13 konsolidasi): kedua UPDATE public.materials (RESTO dan
-- CENTRAL) tidak lagi mengisi price dan new_price dengan p_unit_price. Harga nota tetap tersimpan di
-- purchase_entries.unit_price (riwayat), harga sebelumnya di prev_unit_price, dan WAC per lokasi tetap
-- dihitung di material_location_costs. Harga master hanya berubah lewat edit eksplisit di Master Bahan.

CREATE OR REPLACE FUNCTION public.atomic_record_purchase_location_wac(p_tenant_id uuid, p_material_id bigint, p_supplier_id bigint, p_qty numeric, p_unit text, p_unit_price numeric, p_date date, p_destination text, p_input_by uuid, p_notes text, p_expired_date date, p_request_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_material public.materials%ROWTYPE;
  v_location public.stock_location;
  v_stock numeric;
  v_stock_qty numeric;
  v_line_total numeric;
  v_stock_unit_cost numeric;
  v_old_cost numeric;
  v_new_cost numeric;
  v_new_global_cost numeric;
  v_purchase_id bigint;
  v_duplicate public.transactions%ROWTYPE;
  v_batch_no text;
BEGIN
  IF p_tenant_id IS NULL OR (public.get_auth_tenant_id() IS DISTINCT FROM p_tenant_id AND NOT public.is_super_admin()) THEN
    RAISE EXCEPTION 'Akses tenant ditolak.' USING ERRCODE = '42501';
  END IF;
  IF p_request_key IS NULL OR btrim(p_request_key) = '' THEN
    RAISE EXCEPTION 'Request key pembelian wajib diisi.';
  END IF;
  IF COALESCE(p_qty, 0) <= 0 OR COALESCE(p_unit_price, 0) < 0 THEN
    RAISE EXCEPTION 'Kuantitas harus lebih dari 0 dan harga tidak boleh negatif.';
  END IF;
  IF upper(p_destination) NOT IN ('RESTO', 'CENTRAL') THEN
    RAISE EXCEPTION 'Lokasi tujuan tidak valid.';
  END IF;

  -- Serialize retries sharing the same request key before checking idempotency.
  PERFORM pg_advisory_xact_lock(hashtext(p_tenant_id::text), hashtext('purchase:' || p_request_key));

  SELECT * INTO v_duplicate
  FROM public.transactions
  WHERE tenant_id = p_tenant_id AND idempotency_key = 'purchase:' || p_request_key
  LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('success', true, 'duplicate', true, 'purchase_id', NULLIF(v_duplicate.source_record_id, '')::bigint);
  END IF;

  v_location := upper(p_destination)::public.stock_location;
  IF EXISTS (
    SELECT 1 FROM public.daily_inventories h
    WHERE h.tenant_id = p_tenant_id AND h.location = v_location AND h.date >= p_date
      AND lower(COALESCE(h.status, 'draft')) IN ('verified', 'closed')
  ) THEN RAISE EXCEPTION 'Pembelian tanggal % di lokasi % ditolak karena tanggal tersebut atau tanggal setelahnya sudah EOD final. Gunakan tanggal penerimaan aktual atau lakukan revisi EOD berurutan.', p_date, v_location; END IF;

  SELECT * INTO v_material
  FROM public.materials
  WHERE id = p_material_id AND tenant_id = p_tenant_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Bahan tidak ditemukan pada tenant ini.'; END IF;

  v_stock_qty := public.convert_material_qty_to_stock_unit_v3(p_tenant_id, p_material_id, p_qty, p_unit);
  IF v_stock_qty <= 0 THEN RAISE EXCEPTION 'Kuantitas setelah konversi satuan harus lebih dari 0.'; END IF;
  v_line_total := p_qty * p_unit_price;
  v_stock_unit_cost := v_line_total / v_stock_qty;
  v_stock := CASE WHEN v_location = 'RESTO' THEN COALESCE(v_material.qty_resto, 0) ELSE COALESCE(v_material.qty_central, 0) END;
  SELECT average_unit_cost INTO v_old_cost
  FROM public.material_location_costs
  WHERE tenant_id = p_tenant_id AND material_id = p_material_id AND location = v_location
  FOR UPDATE;
  v_old_cost := COALESCE(v_old_cost, public.legacy_material_stock_unit_cost_v3(p_tenant_id, p_material_id), 0);
  v_new_cost := CASE WHEN v_stock + v_stock_qty > 0 THEN ((v_stock * v_old_cost) + (v_stock_qty * v_stock_unit_cost)) / (v_stock + v_stock_qty) ELSE v_stock_unit_cost END;

  INSERT INTO public.material_location_costs (tenant_id, material_id, location, average_unit_cost, source, is_opening_estimated, updated_at)
  VALUES (p_tenant_id, p_material_id, v_location, v_new_cost, 'PURCHASE_WAC', (v_stock > 0), now())
  ON CONFLICT (tenant_id, material_id, location) DO UPDATE
  SET average_unit_cost = EXCLUDED.average_unit_cost,
      source = 'PURCHASE_WAC',
      is_opening_estimated = CASE WHEN v_stock > 0 THEN material_location_costs.is_opening_estimated ELSE false END,
      updated_at = now();

  IF v_location = 'RESTO' THEN
    UPDATE public.materials SET qty_resto = COALESCE(qty_resto, 0) + v_stock_qty,
      updated_at = now()
    WHERE id = p_material_id AND tenant_id = p_tenant_id;
  ELSE
    UPDATE public.materials SET qty_central = COALESCE(qty_central, 0) + v_stock_qty,
      updated_at = now()
    WHERE id = p_material_id AND tenant_id = p_tenant_id;
  END IF;

  IF p_expired_date IS NOT NULL THEN
    v_batch_no := to_char(p_date, 'YYYYMMDD') || '-' || p_material_id::text || '-' || substring(md5(p_request_key) from 1 for 4);
    INSERT INTO public.material_batches
      (tenant_id, material_id, batch_number, batch_no, expiry_date, expired_date,
        received_at, location, quantity, qty_resto, qty_central, status)
    VALUES (p_tenant_id, p_material_id, v_batch_no, v_batch_no, p_expired_date, p_expired_date,
      p_date, v_location::text, v_stock_qty,
      CASE WHEN v_location = 'RESTO' THEN v_stock_qty ELSE 0 END,
      CASE WHEN v_location = 'CENTRAL' THEN v_stock_qty ELSE 0 END,
      'active');
  END IF;

  INSERT INTO public.purchase_entries (tenant_id, material_id, supplier_id, qty, unit, unit_price, date, input_by, notes, prev_unit_price, prev_location_avg_cost)
  VALUES (p_tenant_id, p_material_id, p_supplier_id, p_qty, p_unit, p_unit_price, p_date, COALESCE(auth.uid(), p_input_by), p_notes, COALESCE(NULLIF(v_material.new_price, 0), v_material.price, 0), v_old_cost)
  RETURNING id INTO v_purchase_id;

  IF v_batch_no IS NOT NULL THEN
    UPDATE public.material_batches SET purchase_entry_id = v_purchase_id
    WHERE tenant_id = p_tenant_id AND material_id = p_material_id AND batch_no = v_batch_no;
  END IF;

  INSERT INTO public.transactions (tenant_id, date, material_id, type, location, qty, amount, notes, created_by,
    unit_cost_snapshot, source_module, source_record_id, idempotency_key)
  VALUES (p_tenant_id, p_date, p_material_id, 'PURCHASE_IN', v_location, v_stock_qty, v_line_total,
    COALESCE(p_notes, 'Daily Purchase') || ' [ID:' || v_purchase_id || ']', p_input_by,
    v_stock_unit_cost, 'purchase_entry', v_purchase_id::text, 'purchase:' || p_request_key);

  SELECT CASE WHEN COALESCE(m.qty_resto, 0) * COALESCE(r.average_unit_cost, 0) + COALESCE(m.qty_central, 0) * COALESCE(c.average_unit_cost, 0) > 0
    THEN (COALESCE(m.qty_resto, 0) * COALESCE(r.average_unit_cost, 0) + COALESCE(m.qty_central, 0) * COALESCE(c.average_unit_cost, 0)) /
      NULLIF(COALESCE(m.qty_resto, 0) + COALESCE(m.qty_central, 0), 0)
    ELSE COALESCE(m.avg_cost, m.price, 0) END
  INTO v_new_global_cost
  FROM public.materials m
  LEFT JOIN public.material_location_costs r ON r.tenant_id = m.tenant_id AND r.material_id = m.id AND r.location = 'RESTO'
  LEFT JOIN public.material_location_costs c ON c.tenant_id = m.tenant_id AND c.material_id = m.id AND c.location = 'CENTRAL'
  WHERE m.id = p_material_id AND m.tenant_id = p_tenant_id;
  UPDATE public.materials SET avg_cost = GREATEST(COALESCE(v_new_global_cost, 0) * public.stock_units_per_pack_v3(p_tenant_id, p_material_id), 0)
  WHERE id = p_material_id AND tenant_id = p_tenant_id
    AND NOT COALESCE(is_prep_output, false);

  RETURN jsonb_build_object('success', true, 'duplicate', false, 'purchase_id', v_purchase_id, 'stock_qty', v_stock_qty, 'stock_unit_cost', v_stock_unit_cost, 'average_unit_cost', v_new_cost, 'batch_no', v_batch_no);
END;
$function$;
