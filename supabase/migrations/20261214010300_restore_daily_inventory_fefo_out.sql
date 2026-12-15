BEGIN;

-- Preserve the public v14 wrapper and restore FEFO inside its existing transaction.
CREATE OR REPLACE FUNCTION public.atomic_save_daily_inventory_v4(
  p_tenant_id uuid,
  p_date date,
  p_location text,
  p_items jsonb,
  p_is_closing boolean DEFAULT false,
  p_user_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_location public.stock_location;
  v_user_id uuid := COALESCE(auth.uid(), p_user_id);
  v_user_role text;
  v_is_manager boolean := false;
  v_header_id bigint;
  v_status text;
  v_branch_id uuid;
  v_item jsonb;
  v_normalized_items jsonb := '[]'::jsonb;
  v_material public.materials%ROWTYPE;
  v_material_id bigint;
  v_opening numeric(16,4);
  v_opening_source text;
  v_previous_date date;
  v_out_input numeric(16,4);
  v_out_unit text;
  v_out numeric(16,4);
  v_out_confirmed boolean;
  v_zero_confirmed boolean;
  v_broken numeric(16,4);
  v_broken_unit text;
  v_broken_base numeric(16,4);
  v_broken_confirmed boolean;
  v_broken_tracking boolean;
  v_expiry_tracking boolean;
  v_pack_units numeric(16,4);
  v_stock_movement numeric(16,4);
  v_waste numeric(16,4);
  v_production_usage numeric(16,4);
  v_book_closing numeric(16,4);
  v_raw_full numeric(16,4);
  v_full numeric(16,4);
  v_active_lot_id uuid;
  v_active_lot_expiry date;
  v_lot_total numeric(16,4);
  v_has_invalid_lots boolean;
  v_override_reason text;
  v_result jsonb;
  v_detail_id bigint;
  v_batch record;
  v_remaining numeric(16,4);
  v_take numeric(16,4);
  v_new_open_lot_id uuid;
  v_first_expiry date;
  v_fefo_exception boolean;
  v_book_qty_before_close numeric(16,4);
  v_master_balance numeric(16,4);
BEGIN
  IF p_tenant_id IS NULL OR (public.bv2_auth_tenant_id() IS DISTINCT FROM p_tenant_id AND NOT public.bv2_is_superadmin()) THEN
    RAISE EXCEPTION 'Akses tenant ditolak.' USING ERRCODE = '42501';
  END IF;
  IF p_date IS NULL THEN RAISE EXCEPTION 'Tanggal inventaris wajib diisi.'; END IF;
  IF upper(COALESCE(p_location,'')) NOT IN ('RESTO','CENTRAL') THEN RAISE EXCEPTION 'Lokasi inventaris tidak valid.'; END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Data item inventaris harus berupa array yang tidak kosong.';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_items) x GROUP BY (x->>'material_id') HAVING COUNT(*) > 1) THEN
    RAISE EXCEPTION 'Ada material duplikat dalam satu pengiriman Daily Inventory.';
  END IF;

  SELECT m.branch_id INTO v_branch_id
  FROM public.materials m
  WHERE m.id = NULLIF((p_items->0)->>'material_id', '')::bigint
    AND m.tenant_id = p_tenant_id
  LIMIT 1;
  v_branch_id := COALESCE(v_branch_id, public.bv2_auth_branch_id());
  IF v_branch_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.branches b WHERE b.id = v_branch_id AND b.tenant_id = p_tenant_id
  ) THEN
    RAISE EXCEPTION 'Cabang inventaris tidak valid.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.bv2_assert_branch_access(v_branch_id);

  v_location := upper(p_location)::public.stock_location;
  SELECT u.role::text INTO v_user_role FROM public.users u WHERE u.id = auth.uid() AND u.tenant_id = p_tenant_id LIMIT 1;
  v_is_manager := public.bv2_is_superadmin() OR public.bv2_is_admin() OR lower(COALESCE(v_user_role,'')) IN ('admin / owner','admin  owner','owner','supervisor','super admin');
  PERFORM pg_advisory_xact_lock(hashtext(p_tenant_id::text), hashtext(COALESCE(v_branch_id::text, '') || ':' || p_date::text || ':' || v_location::text));

  -- Periksa kelengkapan material HANYA pada cabang yang sedang aktif (v_branch_id)
  IF p_is_closing AND EXISTS (
    SELECT 1 FROM public.materials m
    WHERE m.tenant_id = p_tenant_id
      AND (v_branch_id IS NULL OR m.branch_id = v_branch_id)
      AND COALESCE(m.is_active, true) = true
      AND upper(COALESCE(m.category,'')) <> 'ASSET'
      AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_items) x WHERE (x->>'material_id')::bigint = m.id)
  ) THEN
    RAISE EXCEPTION 'Closing ditolak: ada material aktif pada cabang ini yang belum dimuat pada halaman. Muat ulang Daily Inventory lalu periksa seluruh halaman.';
  END IF;

  SELECT h.id, h.status INTO v_header_id, v_status
  FROM public.daily_inventories h
  WHERE h.tenant_id = p_tenant_id
    AND (v_branch_id IS NULL OR h.branch_id = v_branch_id)
    AND h.date = p_date
    AND h.location = v_location
  ORDER BY h.id ASC
  LIMIT 1
  FOR UPDATE;
  IF FOUND AND lower(COALESCE(v_status,'draft')) IN ('verified','closed') THEN
    RAISE EXCEPTION 'EOD tanggal % lokasi % sudah terkunci.', p_date, v_location;
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) ORDER BY (value->>'material_id')::bigint LOOP
    v_material_id := NULLIF(v_item->>'material_id','')::bigint;
    IF v_material_id IS NULL THEN RAISE EXCEPTION 'Setiap baris wajib memiliki material_id.'; END IF;
    SELECT * INTO v_material FROM public.materials m WHERE m.id = v_material_id AND m.tenant_id = p_tenant_id AND m.branch_id = v_branch_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Material % tidak ditemukan pada tenant ini.', v_material_id; END IF;

    SELECT o.opening_qty, o.opening_qty_source, o.previous_date
    INTO v_opening, v_opening_source, v_previous_date
    FROM public.daily_inventory_opening_v4(p_tenant_id, p_date, v_location, v_material_id) o;

    v_out_input := NULLIF(v_item->>'out_qty_input','')::numeric;
    v_out_unit := COALESCE(NULLIF(btrim(v_item->>'out_unit'),''), v_material.unit);
    v_out_confirmed := COALESCE((v_item->>'out_confirmed')::boolean, false);
    v_zero_confirmed := COALESCE((v_item->>'zero_activity_confirmed')::boolean, false);
    IF v_out_input IS NOT NULL THEN
      v_out := public.convert_material_qty_to_stock_unit_v3(p_tenant_id, v_material_id, v_out_input, v_out_unit);
    ELSE
      v_out := COALESCE(NULLIF(v_item->>'out_qty','')::numeric, 0);
    END IF;
    IF v_out < 0 THEN RAISE EXCEPTION 'OUT tidak boleh negatif untuk material %.', v_material.name; END IF;
    IF p_is_closing AND NOT v_out_confirmed THEN
      RAISE EXCEPTION 'Closing ditolak: OUT % belum dikonfirmasi. Isi pemakaian aktual atau konfirmasi nol.', v_material.name;
    END IF;
    IF v_zero_confirmed AND COALESCE(v_out_input, v_out, 0) <> 0 THEN
      RAISE EXCEPTION 'Material % ditandai OUT=0 tetapi kuantitas OUT tidak nol.', v_material.name;
    END IF;

    v_broken_tracking := COALESCE(v_material.broken_tracking_enabled, false);
    v_broken_confirmed := COALESCE((v_item->>'broken_confirmed')::boolean, false);
    v_broken_unit := COALESCE(NULLIF(btrim(v_item->>'broken_unit'),''), v_material.unit);
    v_broken := NULLIF(v_item->>'broken_qty','')::numeric;
    IF v_broken_tracking AND p_is_closing AND (v_broken IS NULL OR NOT v_broken_confirmed) THEN
      RAISE EXCEPTION 'Closing ditolak: BROKEN % wajib diisi dari hasil timbang.', v_material.name;
    END IF;
    IF v_broken IS NULL THEN v_broken := 0; END IF;
    IF v_broken < 0 THEN RAISE EXCEPTION 'BROKEN tidak boleh negatif untuk material %.', v_material.name; END IF;
    IF v_broken_tracking THEN
      v_broken_base := public.convert_material_qty_to_stock_unit_v3(p_tenant_id, v_material_id, v_broken, v_broken_unit);
    ELSE
      v_broken_base := 0;
      v_broken_confirmed := true;
    END IF;

    SELECT COALESCE(SUM(t.qty), 0) INTO v_stock_movement
    FROM public.transactions t
    WHERE t.tenant_id = p_tenant_id AND t.material_id = v_material_id AND t.location = v_location AND t.date = p_date
      AND COALESCE(t.is_reversed, false) = false
      AND t.type NOT IN ('POS_SALE', 'POS_DEDUCTION', 'WASTE', 'BREAKAGE', 'EXPIRED', 'COMP')
      AND NOT (t.type = 'OUT' AND COALESCE(t.source_module, '') IN ('daily_inventory', 'production'));
    SELECT COALESCE(SUM(ABS(t.qty)), 0) INTO v_waste
    FROM public.transactions t
    WHERE t.tenant_id = p_tenant_id AND t.material_id = v_material_id AND t.location = v_location AND t.date = p_date
      AND t.type IN ('WASTE','BREAKAGE','EXPIRED','COMP') AND COALESCE(t.is_reversed, false) = false;
    SELECT COALESCE(SUM(ABS(t.qty)), 0) INTO v_production_usage
    FROM public.transactions t
    WHERE t.tenant_id = p_tenant_id AND t.material_id = v_material_id AND t.location = v_location AND t.date = p_date
      AND t.type = 'OUT' AND t.source_module = 'production' AND COALESCE(t.is_reversed, false) = false;

    v_book_closing := v_opening + COALESCE(v_stock_movement,0) - v_out - COALESCE(v_waste,0) - COALESCE(v_production_usage,0);
    IF v_book_closing < -0.0001 THEN RAISE EXCEPTION 'Saldo akhir buku negatif untuk %. Periksa mutasi hari ini.', v_material.name; END IF;
    v_book_closing := GREATEST(v_book_closing, 0);

    v_pack_units := GREATEST(public.stock_units_per_pack_v3(p_tenant_id, v_material_id), 0.000001);
    v_raw_full := v_book_closing / v_pack_units;
    v_full := GREATEST(floor(v_raw_full + 0.00000001), 0);

    v_expiry_tracking := COALESCE(v_material.expiry_tracking_enabled,false);
    v_active_lot_id := NULL;
    v_override_reason := NULLIF(btrim(v_item->>'fefo_override_reason'),'');

    v_item := v_item || jsonb_build_object(
      'opening_qty', v_opening,
      'opening_qty_source', v_opening_source,
      'out_qty', v_out,
      'out_qty_input', v_out_input,
      'out_unit', v_out_unit,
      'out_confirmed', v_out_confirmed,
      'zero_activity_confirmed', v_zero_confirmed,
      'broken_qty', CASE WHEN v_broken_tracking THEN v_broken ELSE 0 END,
      'broken_unit', v_broken_unit,
      'broken_confirmed', v_broken_confirmed,
      'full_qty', v_full,
      'closing_qty', v_book_closing,
      'is_counted', true,
      'opening_active_open_lot_id', v_active_lot_id,
      'fefo_override_reason', v_override_reason,
      'v4_broken_base', v_broken_base,
      'v4_broken_tracking', v_broken_tracking,
      'v4_expiry_tracking', v_expiry_tracking,
      'v4_book_closing', v_book_closing,
      'v4_out', v_out,
      'v4_stock_movement', COALESCE(v_stock_movement,0),
      'v4_waste', COALESCE(v_waste,0),
      'v4_production_usage', COALESCE(v_production_usage,0)
    );
    v_normalized_items := v_normalized_items || jsonb_build_array(v_item);
  END LOOP;

  v_result := public.atomic_save_daily_inventory_v3(p_tenant_id, p_date, p_location, v_normalized_items, p_is_closing, v_user_id);
  v_header_id := (v_result->>'inventory_id')::bigint;

  FOR v_item IN SELECT value FROM jsonb_array_elements(v_normalized_items) ORDER BY (value->>'material_id')::bigint LOOP
    v_material_id := (v_item->>'material_id')::bigint;
    SELECT i.id, i.book_qty_before_close INTO v_detail_id, v_book_qty_before_close
    FROM public.daily_inventory_items i
    WHERE i.inventory_id = v_header_id AND i.material_id = v_material_id
      AND i.tenant_id = p_tenant_id AND i.branch_id = v_branch_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Detail EOD material % tidak ditemukan pada cabang aktif.', v_material_id; END IF;
    UPDATE public.daily_inventory_items i SET
      branch_id = COALESCE(i.branch_id, v_branch_id),
      prev_full_qty = NULLIF(v_item->>'opening_qty','')::numeric,
      opening_qty_snapshot = NULLIF(v_item->>'opening_qty','')::numeric,
      opening_full_qty = NULLIF(v_item->>'opening_full_qty','')::numeric,
      opening_broken_qty = NULLIF(v_item->>'opening_broken_qty','')::numeric,
      closing_broken_qty_base = NULLIF(v_item->>'v4_broken_base','')::numeric,
      broken_unit = NULLIF(v_item->>'broken_unit',''),
      broken_confirmed = COALESCE((v_item->>'broken_confirmed')::boolean,false),
      out_qty_input = NULLIF(v_item->>'out_qty_input','')::numeric,
      out_unit = NULLIF(v_item->>'out_unit',''),
      out_confirmed = COALESCE((v_item->>'out_confirmed')::boolean,false),
      zero_activity_confirmed = COALESCE((v_item->>'zero_activity_confirmed')::boolean,false),
      closing_full_inferred_qty = NULLIF(v_item->>'full_qty','')::numeric,
      opening_active_open_lot_id = NULLIF(v_item->>'opening_active_open_lot_id','')::uuid,
      fefo_override_reason = NULLIF(v_item->>'fefo_override_reason',''),
      net_stock_movement_qty = COALESCE(NULLIF(v_item->>'v4_stock_movement','')::numeric,0),
      stock_based_usage_qty = COALESCE(NULLIF(v_item->>'opening_qty','')::numeric,0)
        + COALESCE(NULLIF(v_item->>'v4_stock_movement','')::numeric,0)
        - COALESCE(NULLIF(v_item->>'closing_qty','')::numeric,0)
        - COALESCE(NULLIF(v_item->>'v4_waste','')::numeric,0)
        - COALESCE(NULLIF(v_item->>'v4_production_usage','')::numeric,0),
      usage_variance_qty = (COALESCE(NULLIF(v_item->>'opening_qty','')::numeric,0)
        + COALESCE(NULLIF(v_item->>'v4_stock_movement','')::numeric,0)
        - COALESCE(NULLIF(v_item->>'closing_qty','')::numeric,0)
        - COALESCE(NULLIF(v_item->>'v4_waste','')::numeric,0)
        - COALESCE(NULLIF(v_item->>'v4_production_usage','')::numeric,0))
        - COALESCE(NULLIF(v_item->>'out_qty','')::numeric,0),
      production_usage_qty = COALESCE(NULLIF(v_item->>'v4_production_usage','')::numeric,0),
      terpakai_qty = COALESCE(NULLIF(v_item->>'out_qty','')::numeric,0) + COALESCE(NULLIF(v_item->>'v4_waste','')::numeric,0),
      usage_value = CASE WHEN p_is_closing THEN (COALESCE(NULLIF(v_item->>'out_qty','')::numeric,0) + COALESCE(NULLIF(v_item->>'v4_waste','')::numeric,0)) * COALESCE(i.unit_cost_snapshot,0) ELSE NULL END,
      reconciliation_status = CASE WHEN p_is_closing THEN 'CLOSED_BOOK_PLUS_BROKEN' ELSE 'PENDING' END
    WHERE i.id = v_detail_id;

    IF p_is_closing AND COALESCE((v_item->>'v4_expiry_tracking')::boolean,false) THEN
      v_out := (v_item->>'v4_out')::numeric;
      v_broken_base := (v_item->>'v4_broken_base')::numeric;
      v_override_reason := NULLIF(btrim(v_item->>'fefo_override_reason'),'');

      SELECT CASE WHEN v_location='RESTO' THEN m.qty_resto ELSE m.qty_central END
      INTO v_master_balance
      FROM public.materials m
      WHERE m.id=v_material_id AND m.tenant_id=p_tenant_id AND m.branch_id=v_branch_id;

      -- The master snapshot includes manual IN and previously posted waste or production.
      -- At closing, only the new EOD OUT should deplete these lot balances.
      PERFORM 1
      FROM public.material_batches b
      WHERE b.tenant_id=p_tenant_id AND b.branch_id=v_branch_id AND b.material_id=v_material_id
      ORDER BY b.id FOR UPDATE;

      SELECT COALESCE(SUM(l.qty_here),0),
             COALESCE(bool_or(l.qty_here<0 OR (
               l.qty_here>0 AND (NOT l.lot_qty_verified OR l.expiry_date IS NULL)
             )),false)
      INTO v_lot_total, v_has_invalid_lots
      FROM (
        SELECT CASE WHEN v_location='RESTO' THEN b.qty_resto ELSE b.qty_central END AS qty_here,
               COALESCE(b.lot_qty_verified,false) AS lot_qty_verified,
               COALESCE(b.expired_date,b.expiry_date) AS expiry_date
        FROM public.material_batches b
        WHERE b.tenant_id=p_tenant_id AND b.branch_id=v_branch_id AND b.material_id=v_material_id
          AND lower(COALESCE(b.status,'active'))='active'
      ) l;

      IF v_has_invalid_lots
        OR v_lot_total IS DISTINCT FROM v_book_qty_before_close
        OR (v_lot_total-v_out) IS DISTINCT FROM v_master_balance THEN
        RAISE EXCEPTION 'Saldo lot dan master material % tidak cocok untuk closing. Rekonsiliasi lot terlebih dahulu.',v_material_id;
      END IF;

      SELECT s.active_open_lot_id, COALESCE(b.expired_date,b.expiry_date)
      INTO v_active_lot_id, v_active_lot_expiry
      FROM public.material_open_lot_state s
      JOIN public.material_batches b ON b.id=s.active_open_lot_id
        AND b.tenant_id=s.tenant_id AND b.branch_id=s.branch_id AND b.material_id=s.material_id
      WHERE s.tenant_id=p_tenant_id AND s.branch_id=v_branch_id AND s.material_id=v_material_id
        AND s.location=v_location AND lower(COALESCE(b.status,'active'))='active'
        AND (CASE WHEN v_location='RESTO' THEN b.qty_resto ELSE b.qty_central END)>0;

      SELECT MIN(COALESCE(b.expired_date,b.expiry_date)) INTO v_first_expiry
      FROM public.material_batches b
      WHERE b.tenant_id=p_tenant_id AND b.branch_id=v_branch_id AND b.material_id=v_material_id
        AND lower(COALESCE(b.status,'active'))='active'
        AND (CASE WHEN v_location='RESTO' THEN b.qty_resto ELSE b.qty_central END)>0;

      v_fefo_exception := v_out>0 AND v_active_lot_expiry>v_first_expiry;
      IF v_fefo_exception AND (NOT v_is_manager OR v_override_reason IS NULL) THEN
        RAISE EXCEPTION 'Lot terbuka material % berbeda dari urutan FEFO. Persetujuan dan alasan manager diperlukan.',v_material_id;
      END IF;

      v_remaining := v_out;
      FOR v_batch IN
        SELECT b.id,
               CASE WHEN v_location='RESTO' THEN b.qty_resto ELSE b.qty_central END AS qty_here
        FROM public.material_batches b
        WHERE b.tenant_id=p_tenant_id AND b.branch_id=v_branch_id AND b.material_id=v_material_id
          AND lower(COALESCE(b.status,'active'))='active'
          AND (CASE WHEN v_location='RESTO' THEN b.qty_resto ELSE b.qty_central END)>0
        ORDER BY (b.id=v_active_lot_id) DESC NULLS LAST,
                 COALESCE(b.expired_date,b.expiry_date) ASC NULLS LAST,b.created_at,b.id
      LOOP
        EXIT WHEN v_remaining<=0;
        v_take := LEAST(v_batch.qty_here,v_remaining);
        UPDATE public.material_batches b
        SET qty_resto=CASE WHEN v_location='RESTO' THEN b.qty_resto-v_take ELSE b.qty_resto END,
            qty_central=CASE WHEN v_location='CENTRAL' THEN b.qty_central-v_take ELSE b.qty_central END,
            updated_at=now()
        WHERE b.id=v_batch.id AND b.tenant_id=p_tenant_id AND b.branch_id=v_branch_id
          AND b.material_id=v_material_id;

        INSERT INTO public.material_lot_movements_v4 AS movement (
          tenant_id,branch_id,material_id,location,batch_id,daily_inventory_item_id,
          movement_qty,movement_type,idempotency_key,reason,created_by,reversed_at
        ) VALUES (
          p_tenant_id,v_branch_id,v_material_id,v_location,v_batch.id,v_detail_id,
          -v_take,'EOD_OUT','daily-lot:'||v_detail_id||':EOD_OUT:'||v_batch.id,
          COALESCE(v_override_reason,'OUT Daily Inventory'),v_user_id,NULL
        )
        ON CONFLICT (tenant_id,idempotency_key) DO UPDATE
        SET movement_qty=EXCLUDED.movement_qty,reason=EXCLUDED.reason,created_by=EXCLUDED.created_by,
            reversed_at=NULL,created_at=now()
        WHERE movement.branch_id=EXCLUDED.branch_id AND movement.material_id=EXCLUDED.material_id
          AND movement.location=EXCLUDED.location AND movement.batch_id=EXCLUDED.batch_id
          AND movement.daily_inventory_item_id=EXCLUDED.daily_inventory_item_id
          AND movement.movement_type='EOD_OUT' AND movement.reversed_at IS NOT NULL;
        IF NOT FOUND THEN RAISE EXCEPTION 'Mutasi lot OUT untuk detail % sudah aktif atau cakupannya tidak sesuai.',v_detail_id; END IF;
        v_remaining := v_remaining-v_take;
      END LOOP;
      IF v_remaining>0 THEN
        RAISE EXCEPTION 'Saldo lot tidak cukup untuk OUT material %.',v_material_id;
      END IF;

      v_new_open_lot_id := NULL;
      IF v_broken_base>0 THEN
        SELECT b.id INTO v_new_open_lot_id
        FROM public.material_batches b
        WHERE b.tenant_id=p_tenant_id AND b.branch_id=v_branch_id AND b.material_id=v_material_id
          AND lower(COALESCE(b.status,'active'))='active'
          AND (CASE WHEN v_location='RESTO' THEN b.qty_resto ELSE b.qty_central END)>0
        ORDER BY (b.id=v_active_lot_id) DESC NULLS LAST,
                 COALESCE(b.expired_date,b.expiry_date) ASC NULLS LAST,b.created_at,b.id
        LIMIT 1;
        IF v_new_open_lot_id IS NULL THEN
          RAISE EXCEPTION 'BROKEN material % belum dapat ditautkan ke lot aktif sesudah closing.',v_material_id;
        END IF;
      END IF;

      INSERT INTO public.material_open_lot_state AS lot_state (
        tenant_id,branch_id,material_id,location,active_open_lot_id,opened_at,updated_at
      ) VALUES (
        p_tenant_id,v_branch_id,v_material_id,v_location,v_new_open_lot_id,
        CASE WHEN v_new_open_lot_id IS NOT NULL THEN now() END,now()
      )
      ON CONFLICT (tenant_id,material_id,location) DO UPDATE SET
        active_open_lot_id=EXCLUDED.active_open_lot_id,
        opened_at=CASE
          WHEN EXCLUDED.active_open_lot_id IS NULL THEN NULL
          WHEN lot_state.active_open_lot_id IS DISTINCT FROM EXCLUDED.active_open_lot_id THEN now()
          ELSE lot_state.opened_at END,
        updated_at=now()
      WHERE lot_state.branch_id=EXCLUDED.branch_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'Status lot terbuka material % berada pada cabang lain.',v_material_id; END IF;

      UPDATE public.daily_inventory_items i SET
        opening_active_open_lot_id=v_active_lot_id,active_open_lot_id=v_new_open_lot_id,
        reconciliation_status=CASE
          WHEN v_fefo_exception
          THEN 'CLOSED_WITH_MANAGER_LOT_OVERRIDE' ELSE 'CLOSED_BOOK_PLUS_BROKEN' END
      WHERE i.id=v_detail_id AND i.tenant_id=p_tenant_id AND i.branch_id=v_branch_id;
    END IF;
  END LOOP;

  RETURN v_result || jsonb_build_object('version',4,'opening_policy','previous_closed_eod_plus_ledger','full_policy','inferred_from_book_balance_then_validate_broken','lot_policy','single_open_lot_fefo');
END;
$function$;

COMMIT;
