BEGIN;

ALTER TABLE public.production_trimming_batches
  ADD COLUMN prep_request_key text,
  ADD COLUMN prep_data jsonb;

-- Older installations retain the checks from the original two-stage table.
-- Preserve their actual expression for legacy rows while letting canonical
-- mixed-dimension and split postings carry only the measurements they have.
DO $compat$
DECLARE
  v_step2_check text;
  v_validated boolean;
BEGIN
  SELECT pg_catalog.pg_get_expr(c.conbin, c.conrelid), c.convalidated
  INTO v_step2_check, v_validated
  FROM pg_catalog.pg_constraint c
  WHERE c.conrelid = 'public.production_trimming_batches'::regclass
    AND c.conname = 'ptb_step2_all_or_nothing' AND c.contype = 'c';
  IF FOUND THEN
    ALTER TABLE public.production_trimming_batches DROP CONSTRAINT ptb_step2_all_or_nothing;
    EXECUTE format('ALTER TABLE public.production_trimming_batches ADD CONSTRAINT ptb_step2_all_or_nothing '
      || 'CHECK (prep_request_key IS NOT NULL OR (%s))%s',
      v_step2_check, CASE WHEN v_validated THEN '' ELSE ' NOT VALID' END);
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute a
    WHERE a.attrelid = 'public.production_trimming_batches'::regclass
      AND a.attname IN ('gross_weight', 'clean_weight', 'waste_weight')
      AND a.atttypid = 'numeric'::regtype AND a.atttypmod > 0 AND NOT a.attisdropped
  ) THEN
    -- Keep raw measurements such as .001 kg exact and leave positivity and
    -- legacy upper-bound checks in force.
    ALTER TABLE public.production_trimming_batches
      ALTER COLUMN gross_weight TYPE numeric,
      ALTER COLUMN clean_weight TYPE numeric,
      ALTER COLUMN waste_weight TYPE numeric;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute a
    WHERE a.attrelid = 'public.production_trimming_batches'::regclass
      AND a.attname = 'gross_photo_url' AND a.attnotnull AND NOT a.attisdropped
  ) THEN
    ALTER TABLE public.production_trimming_batches
      ADD CONSTRAINT ptb_legacy_gross_photo_required
      CHECK (prep_request_key IS NOT NULL OR gross_photo_url IS NOT NULL),
      ALTER COLUMN gross_photo_url DROP NOT NULL;
  END IF;
END;
$compat$;

CREATE UNIQUE INDEX production_prep_request_key_idx
  ON public.production_trimming_batches (tenant_id, branch_id, prep_request_key)
  WHERE prep_request_key IS NOT NULL;

-- Existing legacy rows remain editable under their policies. Only the posting
-- RPC (security definer) may write or change canonical new posting snapshots.
CREATE FUNCTION public.protect_prep_posting_v18() RETURNS trigger
LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  IF current_user IN ('authenticated', 'anon') AND (
    (TG_OP <> 'INSERT' AND OLD.prep_request_key IS NOT NULL)
    OR (TG_OP <> 'DELETE' AND (NEW.prep_request_key IS NOT NULL OR NEW.prep_data IS NOT NULL))
  ) THEN
    RAISE EXCEPTION 'Bukti posting olah bahan hanya dapat ditulis lewat RPC.' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER protect_prep_posting_v18 BEFORE INSERT OR UPDATE OR DELETE ON public.production_trimming_batches
FOR EACH ROW EXECUTE FUNCTION public.protect_prep_posting_v18();

-- Convert measurements to a shared physical basis without assuming density.
CREATE FUNCTION public.prep_measurement_v18(
  p_material public.materials,
  p_qty numeric,
  p_unit text,
  p_stock_qty numeric
) RETURNS TABLE(basis_unit text, basis_qty numeric)
LANGUAGE plpgsql STABLE SET search_path = ''
AS $function$
DECLARE
  v_unit text := public.material_unit_key_v18(p_unit);
  v_stock text := public.material_unit_key_v18(p_material.unit);
  v_pack record;
  v_reference text;
  v_qty numeric;
BEGIN
  v_reference := v_unit;
  v_qty := p_qty;
  IF v_unit NOT IN ('mg', 'gr', 'kg', 'ml', 'l') THEN
    SELECT d.* INTO v_pack
    FROM public.material_pack_definition_v18(v_stock, p_material.full_pack) d
    WHERE d.compatible AND d.pack_unit = v_unit;
    IF FOUND AND v_pack.content_unit IN ('mg', 'gr', 'kg', 'ml', 'l', 'pcs') THEN
      IF v_unit = v_stock THEN
        -- A stock-pack identity alone would bypass a conflicting scoped factor.
        PERFORM public.convert_material_qty_to_stock_unit_v3(
          p_material.tenant_id, p_material.id, v_pack.content_qty, v_pack.content_unit
        );
      END IF;
      v_reference := v_pack.content_unit;
      v_qty := p_qty * v_pack.content_qty;
    ELSIF v_stock IN ('mg', 'gr', 'kg', 'ml', 'l', 'pcs') AND p_stock_qty IS NOT NULL THEN
      v_reference := v_stock;
      v_qty := p_stock_qty;
    END IF;
  END IF;
  basis_unit := CASE WHEN v_reference IN ('mg', 'gr', 'kg') THEN 'gr'
                     WHEN v_reference IN ('ml', 'l') THEN 'ml'
                     WHEN v_reference = 'pcs' THEN 'pcs' END;
  basis_qty := v_qty * public.material_unit_ratio_v18(v_reference, basis_unit);
  RETURN NEXT;
END;
$function$;

CREATE FUNCTION public.prep_photo_valid_v18(p_value text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $function$
DECLARE
  v_content bytea;
BEGIN
  IF p_value IS NULL THEN RETURN true; END IF;
  IF length(p_value) > 300000 OR p_value !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$' THEN
    RETURN false;
  END IF;
  v_content := decode(split_part(p_value, ',', 2), 'base64');
  RETURN CASE split_part(split_part(p_value, ';', 1), '/', 2)
    WHEN 'jpeg' THEN substring(v_content FROM 1 FOR 3) = decode('ffd8ff', 'hex')
    WHEN 'png' THEN substring(v_content FROM 1 FOR 8) = decode('89504e470d0a1a0a', 'hex')
    WHEN 'webp' THEN substring(v_content FROM 1 FOR 4) = decode('52494646', 'hex')
      AND substring(v_content FROM 9 FOR 4) = decode('57454250', 'hex')
  END;
EXCEPTION WHEN invalid_parameter_value OR invalid_text_representation THEN
  RETURN false;
END;
$function$;

CREATE FUNCTION public.prep_posting_result_v18(
  p_batch public.production_trimming_batches,
  p_duplicate boolean,
  p_finance boolean
) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = ''
AS $function$
  SELECT (p_batch.prep_data->'result') || jsonb_build_object('duplicate', p_duplicate)
         || CASE WHEN p_finance THEN jsonb_build_object('outputs', (
    SELECT jsonb_agg(output.value || jsonb_build_object('allocated_cost', tx.amount, 'unit_cost', tx.unit_cost_snapshot)
                    ORDER BY output.ordinality)
    FROM jsonb_array_elements(p_batch.prep_data->'result'->'outputs') WITH ORDINALITY AS output(value, ordinality)
    JOIN public.transactions tx
      ON tx.tenant_id = p_batch.tenant_id AND tx.branch_id = p_batch.branch_id
      AND tx.source_module = 'production' AND tx.source_record_id = p_batch.id::text
      AND tx.type = 'IN' AND tx.material_id = (output.value->>'material_id')::bigint
  )) ELSE '{}'::jsonb END;
$function$;

CREATE FUNCTION public.record_olah_bahan_atomic_v18(
  p_tenant_id uuid,
  p_branch_id uuid,
  p_location text,
  p_request_key text,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_role text := public.internal_actor_role();
  v_actor_name text;
  v_day date;
  v_location public.stock_location;
  v_key text := nullif(btrim(p_request_key), '');
  v_kind text;
  v_notes text := nullif(btrim(p_payload->>'notes'), '');
  v_source_id bigint;
  v_source_input_qty numeric;
  v_source_input_unit text;
  v_source_qty numeric;
  v_source_stock numeric;
  v_source_cost numeric;
  v_total_cost numeric;
  v_source_measure record;
  v_residue_qty numeric;
  v_residue_unit text;
  v_residue_measure record;
  v_request jsonb;
  v_request_outputs jsonb;
  v_resolved_outputs jsonb := '[]'::jsonb;
  v_material_name text;
  v_new_stock_unit text;
  v_name_matches bigint[];
  v_new_sku text;
  v_outputs jsonb := '[]'::jsonb;
  v_results jsonb := '[]'::jsonb;
  v_output jsonb;
  v_output_id bigint;
  v_output_qty numeric;
  v_output_stock numeric;
  v_output_unit text;
  v_output_count integer;
  v_output_at integer := 0;
  v_measure record;
  v_basis text;
  v_basis_total numeric := 0;
  v_expiry date;
  v_track boolean;
  v_yield numeric;
  v_allocated numeric := 0;
  v_allocation numeric;
  v_ledger_allocated numeric := 0;
  v_ledger_allocation numeric;
  v_cost_per_output numeric;
  v_previous_cost numeric;
  v_wac numeric;
  v_other_location_cost numeric;
  v_other_location_qty numeric;
  v_pack_value numeric;
  v_batch public.production_trimming_batches%ROWTYPE;
  v_source public.materials%ROWTYPE;
  v_target public.materials%ROWTYPE;
  v_source_tx bigint;
  v_target_tx bigint;
  v_lot record;
  v_lot_id uuid;
  v_remaining numeric;
  v_take numeric;
BEGIN
  IF v_actor IS NULL OR coalesce(v_role, '') NOT IN ('superadmin', 'owner', 'head_bar', 'bar')
    OR NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = v_actor AND u.is_active IS TRUE)
    OR (public.bv2_auth_tenant_id() IS DISTINCT FROM p_tenant_id AND NOT public.bv2_is_superadmin()) THEN
    RAISE EXCEPTION 'Akses olah bahan ditolak.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.branches b WHERE b.id = p_branch_id AND b.tenant_id = p_tenant_id AND b.is_active
  ) THEN
    RAISE EXCEPTION 'Cabang olah bahan tidak aktif atau tidak ditemukan.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.bv2_assert_branch_access(p_branch_id);

  IF upper(coalesce(p_location, '')) NOT IN ('RESTO', 'CENTRAL')
    OR v_key IS NULL OR length(v_key) > 128 OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
    OR jsonb_typeof(p_payload->'outputs') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Lokasi, request key, dan daftar hasil olahan valid wajib diisi.' USING ERRCODE = '22023';
  END IF;
  v_output_count := jsonb_array_length(p_payload->'outputs');
  IF v_output_count NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'Pilih minimal satu dan maksimal 50 bahan hasil olahan.' USING ERRCODE = '22023';
  END IF;
  v_location := upper(p_location)::public.stock_location;
  v_day := nullif(p_payload->>'date', '')::date;
  v_kind := upper(coalesce(nullif(p_payload->>'kind', ''), 'TRIMMING'));
  v_source_id := nullif(p_payload->>'source_material_id', '')::bigint;
  v_source_input_qty := nullif(p_payload->>'source_qty', '')::numeric;
  v_source_input_unit := nullif(btrim(p_payload->>'source_unit'), '');
  v_residue_qty := coalesce(nullif(p_payload->>'residue_qty', '')::numeric, 0);
  v_residue_unit := nullif(btrim(p_payload->>'residue_unit'), '');
  IF v_day IS NULL OR v_kind NOT IN ('TRIMMING', 'SPLIT') OR v_source_id IS NULL OR v_source_input_unit IS NULL
    OR coalesce(v_source_input_qty, 0) <= 0 OR v_source_input_qty::text IN ('NaN', 'Infinity', '-Infinity')
    OR v_residue_qty < 0 OR v_residue_qty::text IN ('NaN', 'Infinity', '-Infinity')
    OR (v_residue_qty > 0 AND v_residue_unit IS NULL)
    OR (v_kind = 'SPLIT' AND (v_output_count < 2 OR v_residue_qty <> 0)) THEN
    RAISE EXCEPTION 'Tanggal, jenis proses, bahan asal, satuan, hasil, atau ampas belum valid.' USING ERRCODE = '22023';
  END IF;
  IF (v_kind = 'TRIMMING' AND (nullif(btrim(p_payload->>'photo_before'), '') IS NULL
      OR nullif(btrim(p_payload->>'photo_clean'), '') IS NULL))
    OR (v_residue_qty > 0 AND nullif(btrim(p_payload->>'photo_waste'), '') IS NULL) THEN
    RAISE EXCEPTION 'Foto bahan asal, hasil, dan foto ampas saat ampas positif wajib diisi.' USING ERRCODE = '22023';
  END IF;

  IF NOT public.prep_photo_valid_v18(p_payload->>'photo_before')
    OR NOT public.prep_photo_valid_v18(p_payload->>'photo_clean')
    OR NOT public.prep_photo_valid_v18(p_payload->>'photo_waste') THEN
    RAISE EXCEPTION 'Foto olah bahan wajib berupa JPEG, PNG, atau WebP dengan ukuran maksimal 300.000 karakter.' USING ERRCODE = '22023';
  END IF;

  SELECT jsonb_agg(jsonb_build_object('material_id', o.value->'material_id',
           'new_material_name', nullif(btrim(o.value->>'new_material_name'), ''), 'qty', o.value->'qty',
           'unit', o.value->'unit', 'expiry_date', o.value->'expiry_date') ORDER BY o.ordinality)
    INTO v_request_outputs FROM jsonb_array_elements(p_payload->'outputs') WITH ORDINALITY o(value, ordinality);
  v_request := jsonb_build_object(
    'date', v_day, 'kind', v_kind, 'source_material_id', v_source_id, 'source_qty', v_source_input_qty,
    'source_unit', v_source_input_unit, 'outputs', v_request_outputs, 'residue_qty', v_residue_qty,
    'residue_unit', v_residue_unit, 'processed_into', p_payload->>'processed_into', 'notes', v_notes
  );

  PERFORM pg_advisory_xact_lock(hashtext(p_tenant_id::text), hashtext('prep:' || p_branch_id::text || ':' || v_key));
  SELECT * INTO v_batch FROM public.production_trimming_batches b
  WHERE b.tenant_id = p_tenant_id AND b.branch_id = p_branch_id AND b.prep_request_key = v_key;
  IF FOUND THEN
    IF v_batch.created_by IS DISTINCT FROM v_actor OR v_batch.prep_data->'request_payload' IS DISTINCT FROM v_request
      OR v_batch.prep_data->>'location' IS DISTINCT FROM v_location::text THEN
      RAISE EXCEPTION 'Request key olah bahan sudah digunakan untuk posting lain.' USING ERRCODE = '22023';
    END IF;
    RETURN public.prep_posting_result_v18(v_batch, true, v_role <> 'bar');
  END IF;

  -- Same date/location lock as EOD and the waste posting function.
  PERFORM pg_advisory_xact_lock(hashtext(p_tenant_id::text),
    hashtext(p_branch_id::text || ':' || v_day::text || ':' || v_location::text));
  IF EXISTS (
    SELECT 1 FROM public.daily_inventories h
    WHERE h.tenant_id = p_tenant_id AND h.branch_id = p_branch_id AND h.location = v_location
      AND h.date >= v_day AND lower(coalesce(h.status, 'draft')) IN ('verified', 'closed')
  ) THEN
    RAISE EXCEPTION 'Tanggal olah bahan ditolak karena sudah ada EOD final pada tanggal itu atau sesudahnya.';
  END IF;

  -- Resolve newly named results atomically. Sorted name locks serialize concurrent
  -- creation across prep locations without relying on the browser's material list.
  FOR v_output IN
    SELECT o FROM jsonb_array_elements(v_request_outputs) o ORDER BY lower(o->>'new_material_name'), o->>'material_id'
  LOOP
    v_output_id := nullif(v_output->>'material_id', '')::bigint;
    IF v_output_id IS NULL THEN
      v_material_name := nullif(btrim(v_output->>'new_material_name'), '');
      IF v_material_name IS NULL OR length(v_material_name) > 160 THEN
        RAISE EXCEPTION 'Pilih bahan hasil terdaftar atau beri nama bahan baru yang valid.' USING ERRCODE = '22023';
      END IF;
      PERFORM pg_advisory_xact_lock(hashtext(p_tenant_id::text),
        hashtext('prep-material:' || p_branch_id::text || ':' || lower(v_material_name)));
      SELECT array_agg(m.id ORDER BY m.id) INTO v_name_matches
      FROM public.materials m
      WHERE m.tenant_id = p_tenant_id AND m.branch_id = p_branch_id AND lower(btrim(m.name)) = lower(v_material_name)
        AND upper(coalesce(m.category, '')) <> 'ASSET';
      IF cardinality(v_name_matches) > 1 THEN
        RAISE EXCEPTION 'Nama bahan hasil % tidak unik. Pilih bahan dengan ID.', v_material_name USING ERRCODE = '22023';
      END IF;
      v_output_id := v_name_matches[1];
      IF v_output_id IS NULL THEN
        v_new_stock_unit := CASE public.material_unit_key_v18(v_output->>'unit')
          WHEN 'mg' THEN 'gr' WHEN 'gr' THEN 'gr' WHEN 'kg' THEN 'gr'
          WHEN 'ml' THEN 'ml' WHEN 'l' THEN 'ml' WHEN 'pcs' THEN 'pcs' END;
        IF v_new_stock_unit IS NULL THEN
          RAISE EXCEPTION 'Bahan hasil baru harus memakai satuan dasar massa, volume, atau pcs.' USING ERRCODE = '22023';
        END IF;
        v_new_sku := 'PREP-' || gen_random_uuid();
        INSERT INTO public.materials (tenant_id, branch_id, name, category, unit, full_pack, sku, item_code,
          qty_resto, qty_central, price, new_price, avg_cost, is_active, is_preparable, is_prep_output)
        VALUES (p_tenant_id, p_branch_id, v_material_name, 'Bahan Olahan / Prep', v_new_stock_unit,
          '1 ' || v_new_stock_unit, v_new_sku, v_new_sku, 0, 0, 0, 0, 0, true, false, true)
        RETURNING id INTO v_output_id;
      END IF;
    END IF;
    v_resolved_outputs := v_resolved_outputs || jsonb_build_array(v_output || jsonb_build_object('material_id', v_output_id));
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_resolved_outputs) o
    GROUP BY (o->>'material_id')::bigint
    HAVING (o->>'material_id')::bigint IS NULL OR (o->>'material_id')::bigint = v_source_id OR count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Pilih bahan hasil terdaftar yang berbeda dari asal dan tidak berulang.' USING ERRCODE = '22023';
  END IF;
  -- Acquire all masters in one order before locking any lots or updating balances.
  PERFORM m.id FROM public.materials m
  WHERE m.tenant_id = p_tenant_id AND m.branch_id = p_branch_id
    AND (m.id = v_source_id OR m.id IN (SELECT (o->>'material_id')::bigint FROM jsonb_array_elements(v_resolved_outputs) o))
  ORDER BY m.id FOR UPDATE;
  SELECT * INTO v_source FROM public.materials m
  WHERE m.id = v_source_id AND m.tenant_id = p_tenant_id AND m.branch_id = p_branch_id
    AND coalesce(m.is_active, true) AND upper(coalesce(m.category, '')) <> 'ASSET';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bahan asal tidak aktif atau tidak tersedia pada cabang.' USING ERRCODE = '22023';
  END IF;
  v_source_qty := public.convert_material_qty_to_stock_unit_v3(p_tenant_id, v_source.id, v_source_input_qty, v_source_input_unit);
  v_source_stock := coalesce(CASE v_location WHEN 'RESTO' THEN v_source.qty_resto ELSE v_source.qty_central END, 0);
  IF v_source_stock < v_source_qty THEN
    RAISE EXCEPTION 'Stok bahan asal tidak cukup. Tersedia %, dibutuhkan % %.', v_source_stock, v_source_qty, v_source.unit;
  END IF;
  IF v_source.expiry_tracking_enabled IS TRUE THEN
    PERFORM public.assert_waste_lot_balance_v19(v_source, v_location);
  END IF;
  SELECT * INTO v_source_measure FROM public.prep_measurement_v18(v_source, v_source_input_qty, v_source_input_unit, v_source_qty);
  SELECT * INTO v_residue_measure FROM public.prep_measurement_v18(v_source, v_residue_qty, v_residue_unit, NULL);
  IF v_residue_qty > 0 THEN
    IF v_residue_measure.basis_unit IS NULL AND public.material_unit_key_v18(v_residue_unit) <> public.material_unit_key_v18(v_source.unit) THEN
      RAISE EXCEPTION 'Satuan ampas tidak dikenal untuk bahan asal.' USING ERRCODE = '22023';
    END IF;
    IF v_residue_measure.basis_unit = v_source_measure.basis_unit AND v_residue_measure.basis_qty > v_source_measure.basis_qty THEN
      RAISE EXCEPTION 'Ampas melebihi kuantitas bahan asal.' USING ERRCODE = '22023';
    END IF;
  END IF;

  FOR v_output IN SELECT o FROM jsonb_array_elements(v_resolved_outputs) o ORDER BY (o->>'material_id')::bigint LOOP
    v_output_id := (v_output->>'material_id')::bigint;
    v_output_qty := nullif(v_output->>'qty', '')::numeric;
    v_output_unit := nullif(btrim(v_output->>'unit'), '');
    v_expiry := nullif(v_output->>'expiry_date', '')::date;
    IF coalesce(v_output_qty, 0) <= 0 OR v_output_qty::text IN ('NaN', 'Infinity', '-Infinity')
      OR v_output_unit IS NULL OR (v_expiry IS NOT NULL AND v_expiry < v_day) THEN
      RAISE EXCEPTION 'Kuantitas, satuan, atau kedaluwarsa bahan hasil belum valid.' USING ERRCODE = '22023';
    END IF;
    SELECT * INTO v_target FROM public.materials m
    WHERE m.id = v_output_id AND m.tenant_id = p_tenant_id AND m.branch_id = p_branch_id
      AND coalesce(m.is_active, true) AND upper(coalesce(m.category, '')) <> 'ASSET';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Bahan hasil tidak aktif atau tidak tersedia pada cabang.' USING ERRCODE = '22023';
    END IF;
    v_track := coalesce(v_target.expiry_tracking_enabled, false) OR v_expiry IS NOT NULL;
    IF v_track AND v_expiry IS NULL THEN
      RAISE EXCEPTION 'Tanggal kedaluwarsa diperlukan untuk %.', v_target.name USING ERRCODE = '22023';
    END IF;
    IF v_track AND NOT coalesce(v_target.expiry_tracking_enabled, false)
      AND (coalesce(v_target.qty_resto, 0) <> 0 OR coalesce(v_target.qty_central, 0) <> 0) THEN
      RAISE EXCEPTION 'Rekonsiliasi stok lama sebelum mengaktifkan lot untuk %.', v_target.name USING ERRCODE = '22023';
    END IF;
    IF v_track THEN
      PERFORM public.assert_waste_lot_balance_v19(v_target, v_location);
    END IF;

    v_output_stock := public.convert_material_qty_to_stock_unit_v3(p_tenant_id, v_target.id, v_output_qty, v_output_unit);
    SELECT * INTO v_measure FROM public.prep_measurement_v18(v_target, v_output_qty, v_output_unit, v_output_stock);
    IF v_output_count > 1 AND (v_measure.basis_unit IS NULL OR (v_basis IS NOT NULL AND v_measure.basis_unit <> v_basis)) THEN
      RAISE EXCEPTION 'Semua hasil perlu satuan terukur dalam dimensi yang sama untuk alokasi HPP.' USING ERRCODE = '22023';
    END IF;
    v_basis := v_measure.basis_unit;
    v_basis_total := v_basis_total + coalesce(v_measure.basis_qty, 0);
    v_outputs := v_outputs || jsonb_build_array(jsonb_build_object(
      'material_id', v_target.id, 'material_name', v_target.name, 'qty', v_output_qty, 'unit', v_output_unit,
      'stock_qty', v_output_stock, 'stock_unit', v_target.unit, 'basis_qty', v_measure.basis_qty,
      'expiry_date', v_expiry, 'track', v_track
    ));
  END LOOP;
  IF v_basis = v_source_measure.basis_unit THEN
    IF v_basis_total > v_source_measure.basis_qty
      OR (v_residue_qty > 0 AND v_residue_measure.basis_unit = v_basis
          AND v_basis_total + v_residue_measure.basis_qty > v_source_measure.basis_qty) THEN
      RAISE EXCEPTION 'Hasil dan ampas terukur melebihi kuantitas bahan asal.' USING ERRCODE = '22023';
    END IF;
    v_yield := round(100 * v_basis_total / v_source_measure.basis_qty, 2);
  END IF;

  SELECT coalesce(nullif(btrim(u.name), ''), 'Pengguna Barventis') INTO v_actor_name FROM public.users u WHERE u.id = v_actor;
  SELECT c.average_unit_cost INTO v_source_cost FROM public.material_location_costs c
  WHERE c.tenant_id = p_tenant_id AND c.branch_id = p_branch_id AND c.material_id = v_source.id AND c.location = v_location;
  v_source_cost := greatest(coalesce(v_source_cost, public.legacy_material_stock_unit_cost_v3(p_tenant_id, v_source.id), 0), 0);
  v_total_cost := v_source_qty * v_source_cost;

  INSERT INTO public.production_trimming_batches (tenant_id, branch_id, material_id, batch_number, gross_weight,
    clean_weight, waste_weight, gross_photo_url, clean_photo_url, waste_photo_url, gross_timestamp, clean_timestamp,
    portion_pack_output, status, created_by, prep_request_key)
  VALUES (p_tenant_id, p_branch_id, v_source.id, 'PREP-' || to_char(v_day, 'YYYYMMDD') || '-' || gen_random_uuid(),
    v_source_input_qty,
    CASE WHEN v_yield IS NOT NULL THEN v_source_input_qty * v_basis_total / v_source_measure.basis_qty END,
    CASE WHEN v_residue_qty = 0 THEN 0
         WHEN v_residue_measure.basis_unit = v_source_measure.basis_unit
         THEN v_source_input_qty * v_residue_measure.basis_qty / v_source_measure.basis_qty END,
    p_payload->>'photo_before', p_payload->>'photo_clean', p_payload->>'photo_waste',
    now(), now(), 0, 'STEP2_COMPLETED', v_actor, v_key) RETURNING * INTO v_batch;

  INSERT INTO public.transactions (tenant_id, branch_id, date, material_id, type, location, qty, amount, notes,
    unit_cost_snapshot, source_module, source_record_id, idempotency_key, created_by)
  VALUES (p_tenant_id, p_branch_id, v_day, v_source.id, 'OUT', v_location, -v_source_qty, round(v_total_cost, 2),
    v_batch.batch_number, v_source_cost, 'production', v_batch.id::text, 'prep:' || v_batch.id || ':source', v_actor)
  RETURNING id INTO v_source_tx;

  IF v_source.expiry_tracking_enabled IS TRUE THEN
    v_remaining := v_source_qty;
    FOR v_lot IN
      SELECT b.id, CASE v_location WHEN 'RESTO' THEN b.qty_resto ELSE b.qty_central END AS qty
      FROM public.material_batches b
      WHERE b.tenant_id = p_tenant_id AND b.branch_id = p_branch_id AND b.material_id = v_source.id
        AND lower(coalesce(b.status, 'active')) = 'active' AND b.lot_qty_verified IS TRUE
        AND coalesce(b.expired_date, b.expiry_date) >= v_day
        AND (CASE v_location WHEN 'RESTO' THEN b.qty_resto ELSE b.qty_central END) > 0
      ORDER BY coalesce(b.expired_date, b.expiry_date), b.created_at, b.id
    LOOP
      EXIT WHEN v_remaining = 0;
      v_take := least(v_remaining, v_lot.qty);
      UPDATE public.material_batches b
      SET qty_resto = CASE v_location WHEN 'RESTO' THEN b.qty_resto - v_take ELSE b.qty_resto END,
          qty_central = CASE v_location WHEN 'CENTRAL' THEN b.qty_central - v_take ELSE b.qty_central END,
          updated_at = now()
      WHERE b.id = v_lot.id;
      INSERT INTO public.material_lot_movements_v4 (tenant_id, branch_id, material_id, location, batch_id,
        source_transaction_id, movement_qty, movement_type, idempotency_key, reason, created_by)
      VALUES (p_tenant_id, p_branch_id, v_source.id, v_location, v_lot.id, v_source_tx, -v_take,
        'PRODUCTION_OUT', 'prep:' || v_batch.id || ':lot:' || v_lot.id, v_notes, v_actor);
      IF v_take = v_lot.qty THEN
        UPDATE public.material_open_lot_state s SET active_open_lot_id = NULL, opened_at = NULL, updated_at = now()
        WHERE s.tenant_id = p_tenant_id AND s.branch_id = p_branch_id AND s.material_id = v_source.id
          AND s.location = v_location AND s.active_open_lot_id = v_lot.id;
      END IF;
      v_remaining := v_remaining - v_take;
    END LOOP;
    IF v_remaining <> 0 THEN RAISE EXCEPTION 'Lot aktif yang belum kedaluwarsa tidak cukup untuk bahan asal.'; END IF;
  END IF;

  UPDATE public.materials m
  SET qty_resto = CASE v_location WHEN 'RESTO' THEN v_source_stock - v_source_qty ELSE m.qty_resto END,
      qty_central = CASE v_location WHEN 'CENTRAL' THEN v_source_stock - v_source_qty ELSE m.qty_central END,
      updated_at = now()
  WHERE m.id = v_source.id RETURNING * INTO v_source;
  IF v_source.expiry_tracking_enabled IS TRUE THEN
    PERFORM public.assert_waste_lot_balance_v19(v_source, v_location);
  END IF;

  FOR v_output IN SELECT o FROM jsonb_array_elements(v_outputs) o LOOP
    v_output_at := v_output_at + 1;
    v_output_id := (v_output->>'material_id')::bigint;
    v_output_stock := (v_output->>'stock_qty')::numeric;
    v_expiry := (v_output->>'expiry_date')::date;
    v_track := (v_output->>'track')::boolean;
    SELECT * INTO v_target FROM public.materials m WHERE m.id = v_output_id;

    IF v_output_at = v_output_count THEN
      v_allocation := v_total_cost - v_allocated;
    ELSE
      v_allocation := trunc(v_total_cost * (v_output->>'basis_qty')::numeric / v_basis_total, 8);
    END IF;
    v_allocated := v_allocated + v_allocation;
    -- Cumulative cent rounding closes exactly to the source ledger amount. The
    -- unit snapshot and WAC still use the higher precision allocation.
    v_ledger_allocation := round(v_allocated, 2) - v_ledger_allocated;
    v_ledger_allocated := v_ledger_allocated + v_ledger_allocation;
    v_cost_per_output := v_allocation / v_output_stock;
    v_output_qty := coalesce(CASE v_location WHEN 'RESTO' THEN v_target.qty_resto ELSE v_target.qty_central END, 0);
    v_other_location_qty := coalesce(CASE v_location WHEN 'RESTO' THEN v_target.qty_central ELSE v_target.qty_resto END, 0);
    SELECT c.average_unit_cost INTO v_previous_cost FROM public.material_location_costs c
    WHERE c.tenant_id = p_tenant_id AND c.branch_id = p_branch_id AND c.material_id = v_target.id AND c.location = v_location;
    SELECT c.average_unit_cost INTO v_other_location_cost FROM public.material_location_costs c
    WHERE c.tenant_id = p_tenant_id AND c.branch_id = p_branch_id AND c.material_id = v_target.id AND c.location <> v_location;
    v_previous_cost := coalesce(v_previous_cost, public.legacy_material_stock_unit_cost_v3(p_tenant_id, v_target.id), 0);
    v_other_location_cost := coalesce(v_other_location_cost, public.legacy_material_stock_unit_cost_v3(p_tenant_id, v_target.id), 0);
    v_wac := (v_output_qty * v_previous_cost + v_allocation) / (v_output_qty + v_output_stock);
    v_pack_value := ((v_output_qty + v_output_stock) * v_wac + v_other_location_qty * v_other_location_cost)
      / (v_output_qty + v_output_stock + v_other_location_qty) * public.stock_units_per_pack_v3(p_tenant_id, v_target.id);

    INSERT INTO public.material_location_costs (tenant_id, branch_id, material_id, location, average_unit_cost, source, is_opening_estimated)
    VALUES (p_tenant_id, p_branch_id, v_target.id, v_location, v_wac, 'PRODUCTION_WAC', false)
    ON CONFLICT (tenant_id, material_id, location) DO UPDATE
      SET average_unit_cost = EXCLUDED.average_unit_cost, branch_id = EXCLUDED.branch_id, source = EXCLUDED.source,
          is_opening_estimated = public.material_location_costs.is_opening_estimated AND v_output_qty > 0, updated_at = now();

    UPDATE public.materials m
    SET qty_resto = CASE v_location WHEN 'RESTO' THEN v_output_qty + v_output_stock ELSE m.qty_resto END,
        qty_central = CASE v_location WHEN 'CENTRAL' THEN v_output_qty + v_output_stock ELSE m.qty_central END,
        avg_cost = v_pack_value, new_price = v_pack_value, is_prep_output = true,
        expiry_tracking_enabled = v_track, updated_at = now()
    WHERE m.id = v_target.id RETURNING * INTO v_target;

    INSERT INTO public.transactions (tenant_id, branch_id, date, material_id, type, location, qty, amount, notes,
      unit_cost_snapshot, source_module, source_record_id, idempotency_key, created_by)
    VALUES (p_tenant_id, p_branch_id, v_day, v_target.id, 'IN', v_location, v_output_stock, v_ledger_allocation,
      v_batch.batch_number, v_cost_per_output, 'production', v_batch.id::text, 'prep:' || v_batch.id || ':target:' || v_target.id, v_actor)
    RETURNING id INTO v_target_tx;

    IF v_track THEN
      INSERT INTO public.material_batches (tenant_id, branch_id, material_id, batch_number, batch_no, expiry_date,
        expired_date, received_at, location, quantity, qty_resto, qty_central, status, lot_qty_verified, source_module, source_record_id, idempotency_key)
      VALUES (p_tenant_id, p_branch_id, v_target.id, v_batch.batch_number, v_batch.batch_number, v_expiry,
        v_expiry, v_day, v_location::text, v_output_stock, CASE v_location WHEN 'RESTO' THEN v_output_stock ELSE 0 END,
        CASE v_location WHEN 'CENTRAL' THEN v_output_stock ELSE 0 END, 'ACTIVE', true, 'production', v_batch.id::text,
        'prep:' || v_batch.id || ':receipt:' || v_target.id)
      RETURNING id INTO v_lot_id;
      INSERT INTO public.material_lot_movements_v4 (tenant_id, branch_id, material_id, location, batch_id,
        source_transaction_id, movement_qty, movement_type, idempotency_key, reason, created_by)
      VALUES (p_tenant_id, p_branch_id, v_target.id, v_location, v_lot_id, v_target_tx, v_output_stock,
        'PRODUCTION_IN', 'prep:' || v_batch.id || ':lot:' || v_lot_id, v_notes, v_actor);
      PERFORM public.assert_waste_lot_balance_v19(v_target, v_location);
    END IF;
    v_results := v_results || jsonb_build_array(v_output - 'track' - 'basis_qty');
  END LOOP;

  -- The residue is a measurement on this batch. Gross stock was already removed exactly once.
  UPDATE public.production_trimming_batches b
  SET prep_data = jsonb_build_object(
    'request_payload', v_request, 'kind', v_kind, 'date', v_day, 'location', v_location,
    'material_name', v_source.name, 'actor_name', v_actor_name, 'notes', v_notes,
    'result', jsonb_build_object('success', true, 'duplicate', false, 'batch_id', v_batch.id,
      'batch_number', v_batch.batch_number, 'source_stock_qty', v_source_qty, 'source_stock_unit', v_source.unit,
      'yield_pct', v_yield, 'outputs', v_results, 'residue_qty', v_residue_qty, 'residue_unit', v_residue_unit))
  WHERE b.id = v_batch.id RETURNING * INTO v_batch;

  INSERT INTO public.audit_logs (tenant_id, user_id, actor_name, action, description, table_name, target_entity, target_id, new_data)
  VALUES (p_tenant_id, v_actor, v_actor_name, 'OLAH_BAHAN', 'Stok dan lot olah bahan diposting dalam satu transaksi.',
    'production_trimming_batches', 'production_trimming_batches', v_batch.id::text,
    jsonb_build_object('branch_id', p_branch_id, 'kind', v_kind, 'location', v_location,
      'source_transaction_id', v_source_tx, 'outputs', v_results, 'residue_qty', v_residue_qty, 'residue_unit', v_residue_unit));
  RETURN public.prep_posting_result_v18(v_batch, false, v_role <> 'bar');
END;
$function$;

CREATE FUNCTION public.get_production_residues_v18(
  p_tenant_id uuid, p_branch_id uuid, p_start_date date, p_end_date date
) RETURNS TABLE(
  batch_id uuid, batch_number text, material_id bigint, material_name text, production_date date,
  residue_qty numeric, residue_unit text, photo_evidence_url text, location text, cost_loss numeric, reason text, actor_name text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR coalesce(public.internal_actor_role(), '') NOT IN ('superadmin', 'owner', 'head_bar', 'bar')
    OR NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.is_active IS TRUE)
    OR (public.bv2_auth_tenant_id() IS DISTINCT FROM p_tenant_id AND NOT public.bv2_is_superadmin())
    OR (p_branch_id IS NULL AND coalesce(public.internal_actor_role(), '') NOT IN ('owner', 'superadmin'))
    OR (p_branch_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.branches b WHERE b.id = p_branch_id AND b.tenant_id = p_tenant_id
    )) THEN
    RAISE EXCEPTION 'Akses catatan ampas ditolak.' USING ERRCODE = '42501';
  END IF;
  IF p_branch_id IS NOT NULL THEN PERFORM public.bv2_assert_branch_access(p_branch_id); END IF;
  IF p_start_date IS NULL OR p_end_date IS NULL OR p_start_date > p_end_date THEN
    RAISE EXCEPTION 'Periode catatan ampas tidak valid.' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  SELECT b.id, b.batch_number::text, b.material_id, b.prep_data->>'material_name',
    (b.prep_data->>'date')::date, (b.prep_data->'result'->>'residue_qty')::numeric,
    b.prep_data->'result'->>'residue_unit', b.waste_photo_url, b.prep_data->>'location', 0::numeric,
    b.prep_data->>'notes', b.prep_data->>'actor_name'
  FROM public.production_trimming_batches b
  JOIN public.branches scope ON scope.tenant_id = b.tenant_id AND scope.id = b.branch_id
  WHERE b.tenant_id = p_tenant_id AND (p_branch_id IS NULL OR b.branch_id = p_branch_id)
    AND b.prep_request_key IS NOT NULL
    AND (b.prep_data->>'date')::date BETWEEN p_start_date AND p_end_date
    AND (b.prep_data->'result'->>'residue_qty')::numeric > 0
  ORDER BY (b.prep_data->>'date')::date, b.id;
END;
$function$;

REVOKE ALL ON FUNCTION public.prep_measurement_v18(public.materials,numeric,text,numeric),
  public.prep_posting_result_v18(public.production_trimming_batches,boolean,boolean), public.prep_photo_valid_v18(text),
  public.protect_prep_posting_v18() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_olah_bahan_atomic_v18(uuid,uuid,text,text,jsonb),
  public.get_production_residues_v18(uuid,uuid,date,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_olah_bahan_atomic_v18(uuid,uuid,text,text,jsonb),
  public.get_production_residues_v18(uuid,uuid,date,date) TO authenticated;
NOTIFY pgrst, 'reload schema';

COMMIT;
