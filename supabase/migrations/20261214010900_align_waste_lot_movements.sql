BEGIN;

ALTER TABLE public.material_lot_movements_v4
  ADD COLUMN source_transaction_id bigint REFERENCES public.transactions(id) ON DELETE CASCADE;
CREATE INDEX material_lot_movements_source_transaction
  ON public.material_lot_movements_v4(source_transaction_id) WHERE source_transaction_id IS NOT NULL;

ALTER TABLE public.waste_logs ADD COLUMN reversed_at timestamptz;

-- Callers hold the material lock first, like Daily Inventory. Lock all the
-- material's batches in a consistent order before reading or changing balances.
CREATE FUNCTION public.assert_waste_lot_balance_v19(
  p_material public.materials,
  p_location public.stock_location
) RETURNS void
LANGUAGE plpgsql SET search_path = ''
AS $function$
DECLARE
  v_total numeric;
  v_invalid boolean;
  v_master numeric;
BEGIN
  PERFORM 1 FROM public.material_batches b
  WHERE b.tenant_id = p_material.tenant_id AND b.branch_id = p_material.branch_id
    AND b.material_id = p_material.id
  ORDER BY b.id FOR UPDATE;

  SELECT coalesce(sum(l.qty), 0),
         coalesce(bool_or(l.qty < 0 OR (l.qty > 0 AND (NOT l.verified OR l.expiry IS NULL))), false)
  INTO v_total, v_invalid
  FROM (
    SELECT CASE p_location WHEN 'RESTO' THEN b.qty_resto ELSE b.qty_central END AS qty,
           coalesce(b.lot_qty_verified, false) AS verified,
           coalesce(b.expired_date, b.expiry_date) AS expiry
    FROM public.material_batches b
    WHERE b.tenant_id = p_material.tenant_id AND b.branch_id = p_material.branch_id
      AND b.material_id = p_material.id AND lower(coalesce(b.status, 'active')) = 'active'
  ) l;

  v_master := CASE p_location WHEN 'RESTO' THEN p_material.qty_resto ELSE p_material.qty_central END;
  IF v_invalid OR v_total IS DISTINCT FROM coalesce(v_master, 0) THEN
    RAISE EXCEPTION 'Saldo lot dan master material % tidak cocok. Rekonsiliasi lot sebelum mencatat atau membatalkan waste.',
      p_material.id USING ERRCODE = '22023';
  END IF;
END;
$function$;

CREATE FUNCTION public.atomic_record_waste_v19(
  p_tenant_id uuid,
  p_material_id bigint,
  p_qty numeric,
  p_type text,
  p_location text,
  p_date date,
  p_notes text,
  p_created_by uuid,
  p_request_key text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_branch_id uuid;
  v_material public.materials%ROWTYPE;
  v_type public.transaction_type;
  v_location public.stock_location;
  v_qty numeric(16,4);
  v_stock numeric;
  v_cost numeric;
  v_loss numeric;
  v_tx public.transactions%ROWTYPE;
  v_tx_id bigint;
  v_log_id uuid;
  v_batch record;
  v_remaining numeric;
  v_take numeric;
BEGIN
  IF v_actor IS NULL OR p_tenant_id IS NULL
    OR (public.bv2_auth_tenant_id() IS DISTINCT FROM p_tenant_id AND NOT public.bv2_is_superadmin()) THEN
    RAISE EXCEPTION 'Akses tenant ditolak.' USING ERRCODE = '42501';
  END IF;
  IF p_request_key IS NULL OR btrim(p_request_key) = '' THEN
    RAISE EXCEPTION 'Request key waste wajib diisi.' USING ERRCODE = '22023';
  END IF;
  IF p_qty IS NULL OR p_qty::text IN ('NaN', 'Infinity', '-Infinity') OR round(p_qty,4) <= 0 THEN
    RAISE EXCEPTION 'Kuantitas waste harus lebih dari 0 dalam satuan stok.' USING ERRCODE = '22023';
  END IF;
  IF p_date IS NULL OR upper(coalesce(p_location,'')) NOT IN ('RESTO', 'CENTRAL') THEN
    RAISE EXCEPTION 'Tanggal atau lokasi waste tidak valid.' USING ERRCODE = '22023';
  END IF;
  IF upper(coalesce(p_type,'')) NOT IN ('WASTE', 'BREAKAGE', 'EXPIRED', 'COMP') THEN
    RAISE EXCEPTION 'Tipe waste tidak valid.' USING ERRCODE = '22023';
  END IF;
  v_location := upper(p_location)::public.stock_location;
  v_type := upper(p_type)::public.transaction_type;
  v_qty := round(p_qty,4);

  SELECT m.branch_id INTO v_branch_id FROM public.materials m
  WHERE m.id = p_material_id AND m.tenant_id = p_tenant_id;
  IF v_branch_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.branches b WHERE b.id = v_branch_id AND b.tenant_id = p_tenant_id
  ) THEN
    RAISE EXCEPTION 'Bahan tidak ditemukan pada cabang tenant ini.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.bv2_assert_branch_access(v_branch_id);

  PERFORM pg_advisory_xact_lock(hashtext(p_tenant_id::text), hashtext('waste:' || p_request_key));
  PERFORM pg_advisory_xact_lock(hashtext(p_tenant_id::text),
    hashtext(v_branch_id::text || ':' || p_date::text || ':' || v_location::text));

  SELECT * INTO v_material FROM public.materials m
  WHERE m.id = p_material_id AND m.tenant_id = p_tenant_id AND m.branch_id = v_branch_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Bahan tidak ditemukan pada cabang ini.' USING ERRCODE = '42501'; END IF;

  SELECT * INTO v_tx FROM public.transactions t
  WHERE t.tenant_id = p_tenant_id AND t.idempotency_key = 'waste:' || p_request_key;
  IF FOUND THEN
    IF ROW(v_tx.branch_id, v_tx.material_id, v_tx.qty, v_tx.type, v_tx.location, v_tx.date, v_tx.source_module)
      IS DISTINCT FROM ROW(v_branch_id, p_material_id, -v_qty, v_type, v_location, p_date, 'waste'::text) THEN
      RAISE EXCEPTION 'Request key waste sudah digunakan untuk transaksi lain.' USING ERRCODE = '22023';
    END IF;
    IF v_tx.is_reversed IS TRUE THEN
      RAISE EXCEPTION 'Catatan waste ini sudah dibatalkan. Buat transaksi baru jika perlu.' USING ERRCODE = '55000';
    END IF;
    RETURN jsonb_build_object('success', true, 'duplicate', true, 'quantity', v_qty,
      'cost_loss', v_tx.amount, 'transaction_id', v_tx.id);
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.daily_inventories h
    WHERE h.tenant_id = p_tenant_id AND h.branch_id = v_branch_id AND h.location = v_location
      AND h.date >= p_date AND lower(coalesce(h.status, 'draft')) IN ('verified', 'closed')
  ) THEN
    RAISE EXCEPTION 'Mutasi waste tanggal % ditolak karena tanggal tersebut atau tanggal setelahnya sudah EOD final.', p_date;
  END IF;

  v_stock := coalesce(CASE v_location WHEN 'RESTO' THEN v_material.qty_resto ELSE v_material.qty_central END, 0);
  IF v_stock < v_qty THEN RAISE EXCEPTION 'Stok tidak mencukupi. Tersedia %, dibutuhkan %.', v_stock, v_qty; END IF;
  IF v_material.expiry_tracking_enabled IS TRUE THEN
    PERFORM public.assert_waste_lot_balance_v19(v_material, v_location);
  END IF;

  SELECT average_unit_cost INTO v_cost FROM public.material_location_costs
  WHERE tenant_id = p_tenant_id AND branch_id = v_branch_id AND material_id = p_material_id AND location = v_location
  FOR UPDATE;
  v_cost := coalesce(v_cost, public.legacy_material_stock_unit_cost_v3(p_tenant_id, p_material_id), 0);
  v_loss := v_qty * v_cost;

  INSERT INTO public.waste_logs (tenant_id, branch_id, material_id, quantity, cost_loss, source_type, reason, created_by)
  VALUES (p_tenant_id, v_branch_id, p_material_id, v_qty, v_loss, v_type::text, p_notes, v_actor)
  RETURNING id INTO v_log_id;

  INSERT INTO public.transactions (tenant_id, branch_id, date, material_id, type, location, qty, amount, notes, created_by,
    unit_cost_snapshot, source_module, source_record_id, idempotency_key)
  VALUES (p_tenant_id, v_branch_id, p_date, p_material_id, v_type, v_location, -v_qty, v_loss,
    coalesce(p_notes, 'Waste / loss'), v_actor, v_cost, 'waste', v_log_id::text, 'waste:' || p_request_key)
  RETURNING id INTO v_tx_id;

  IF v_material.expiry_tracking_enabled IS TRUE THEN
    v_remaining := v_qty;
    FOR v_batch IN
      SELECT b.id, CASE v_location WHEN 'RESTO' THEN b.qty_resto ELSE b.qty_central END AS qty
      FROM public.material_batches b
      WHERE b.tenant_id = p_tenant_id AND b.branch_id = v_branch_id AND b.material_id = p_material_id
        AND lower(coalesce(b.status, 'active')) = 'active'
        AND (CASE v_location WHEN 'RESTO' THEN b.qty_resto ELSE b.qty_central END) > 0
      ORDER BY coalesce(b.expired_date, b.expiry_date), b.created_at, b.id
    LOOP
      EXIT WHEN v_remaining = 0;
      v_take := least(v_remaining, v_batch.qty);
      UPDATE public.material_batches b
      SET qty_resto = CASE v_location WHEN 'RESTO' THEN b.qty_resto - v_take ELSE b.qty_resto END,
          qty_central = CASE v_location WHEN 'CENTRAL' THEN b.qty_central - v_take ELSE b.qty_central END,
          updated_at = now()
      WHERE b.id = v_batch.id;

      INSERT INTO public.material_lot_movements_v4 (tenant_id, branch_id, material_id, location, batch_id,
        source_transaction_id, movement_qty, movement_type, idempotency_key, reason, created_by)
      VALUES (p_tenant_id, v_branch_id, p_material_id, v_location, v_batch.id,
        v_tx_id, -v_take, 'WASTE_OUT', 'waste-lot:' || v_tx_id || ':' || v_batch.id, p_notes, v_actor);

      IF v_take = v_batch.qty THEN
        UPDATE public.material_open_lot_state
        SET active_open_lot_id = NULL, opened_at = NULL, updated_at = now()
        WHERE tenant_id = p_tenant_id AND branch_id = v_branch_id AND material_id = p_material_id
          AND location = v_location AND active_open_lot_id = v_batch.id;
      END IF;
      v_remaining := v_remaining - v_take;
    END LOOP;
    IF v_remaining <> 0 THEN
      RAISE EXCEPTION 'Saldo lot tidak cukup untuk waste material %.', p_material_id USING ERRCODE = '22023';
    END IF;
  END IF;

  UPDATE public.materials m
  SET qty_resto = CASE v_location WHEN 'RESTO' THEN v_stock - v_qty ELSE m.qty_resto END,
      qty_central = CASE v_location WHEN 'CENTRAL' THEN v_stock - v_qty ELSE m.qty_central END,
      updated_at = now()
  WHERE m.id = p_material_id RETURNING * INTO v_material;
  IF v_material.expiry_tracking_enabled IS TRUE THEN
    PERFORM public.assert_waste_lot_balance_v19(v_material, v_location);
  END IF;

  INSERT INTO public.audit_logs (tenant_id, user_id, actor_name, action, description, table_name, record_id, details)
  VALUES (p_tenant_id, v_actor, (SELECT name FROM public.users WHERE id = v_actor),
    'RECORD_WASTE', 'Waste dicatat dan stok dikurangi.', 'transactions', v_tx_id,
    jsonb_build_object('branch_id', v_branch_id, 'material_id', p_material_id, 'quantity', v_qty, 'location', v_location,
      'type', v_type, 'cost_loss', v_loss, 'waste_log_id', v_log_id));

  RETURN jsonb_build_object('success', true, 'duplicate', false, 'quantity', v_qty,
    'cost_loss', v_loss, 'transaction_id', v_tx_id);
END;
$function$;

CREATE FUNCTION public.atomic_cancel_waste_v19(
  p_tenant_id uuid,
  p_branch_id uuid,
  p_transaction_id bigint,
  p_reason text DEFAULT 'Dibatalkan dari Catatan Limbah'
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_tx public.transactions%ROWTYPE;
  v_material public.materials%ROWTYPE;
  v_movement record;
  v_quantity numeric;
  v_restored numeric := 0;
  v_tracked boolean;
BEGIN
  IF v_actor IS NULL OR p_tenant_id IS NULL
    OR (public.bv2_auth_tenant_id() IS DISTINCT FROM p_tenant_id AND NOT public.bv2_is_superadmin()) THEN
    RAISE EXCEPTION 'Akses tenant ditolak.' USING ERRCODE = '42501';
  END IF;
  IF coalesce(public.internal_actor_role(), '') NOT IN ('owner', 'central', 'superadmin') THEN
    RAISE EXCEPTION 'Pembatalan waste hanya tersedia untuk Owner, Central, atau Superadmin.' USING ERRCODE = '42501';
  END IF;
  IF nullif(btrim(p_reason), '') IS NULL THEN
    RAISE EXCEPTION 'Alasan pembatalan waste wajib diisi.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_tx FROM public.transactions t
  WHERE t.id = p_transaction_id AND t.tenant_id = p_tenant_id
    AND (p_branch_id IS NULL OR t.branch_id = p_branch_id)
    AND t.type IN ('WASTE', 'BREAKAGE', 'EXPIRED', 'COMP') AND t.qty < 0
    AND t.source_module = 'waste';
  IF NOT FOUND OR v_tx.branch_id IS NULL OR v_tx.date IS NULL OR v_tx.location IS NULL THEN
    RAISE EXCEPTION 'Catatan waste yang dapat dibatalkan tidak ditemukan pada cabang ini.' USING ERRCODE = '22023';
  END IF;
  PERFORM public.bv2_assert_branch_access(v_tx.branch_id);
  PERFORM pg_advisory_xact_lock(hashtext(p_tenant_id::text),
    hashtext(v_tx.branch_id::text || ':' || v_tx.date::text || ':' || v_tx.location::text));

  SELECT * INTO v_material FROM public.materials m
  WHERE m.id = v_tx.material_id AND m.tenant_id = p_tenant_id AND m.branch_id = v_tx.branch_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Material waste tidak tersedia pada cabang ini.' USING ERRCODE = '22023'; END IF;
  SELECT * INTO v_tx FROM public.transactions t
  WHERE t.id = p_transaction_id AND t.tenant_id = p_tenant_id
    AND t.branch_id = v_material.branch_id AND t.material_id = v_material.id
    AND t.type IN ('WASTE', 'BREAKAGE', 'EXPIRED', 'COMP') AND t.qty < 0
    AND t.source_module = 'waste' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Catatan waste tidak ditemukan.' USING ERRCODE = '22023'; END IF;
  IF v_tx.is_reversed IS TRUE THEN
    RETURN jsonb_build_object('success', true, 'duplicate', true, 'transaction_id', v_tx.id);
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.daily_inventories h
    WHERE h.tenant_id = p_tenant_id AND h.branch_id = v_tx.branch_id AND h.location = v_tx.location
      AND h.date >= v_tx.date AND lower(coalesce(h.status, 'draft')) IN ('verified', 'closed')
  ) THEN
    RAISE EXCEPTION 'Pembatalan waste tanggal % ditolak karena tanggal tersebut atau tanggal setelahnya sudah EOD final.', v_tx.date;
  END IF;

  v_quantity := -v_tx.qty;
  v_tracked := coalesce(v_material.expiry_tracking_enabled, false) OR EXISTS (
    SELECT 1 FROM public.material_lot_movements_v4 m WHERE m.source_transaction_id = v_tx.id
  );
  IF v_tracked THEN
    PERFORM public.assert_waste_lot_balance_v19(v_material, v_tx.location);
    FOR v_movement IN
      SELECT m.id, m.batch_id, -m.movement_qty AS qty
      FROM public.material_lot_movements_v4 m
      WHERE m.source_transaction_id = v_tx.id AND m.tenant_id = p_tenant_id
        AND m.branch_id = v_tx.branch_id AND m.material_id = v_tx.material_id AND m.location = v_tx.location
        AND m.movement_type = 'WASTE_OUT' AND m.reversed_at IS NULL AND m.movement_qty < 0
      ORDER BY m.batch_id, m.id
    LOOP
      UPDATE public.material_batches b
      SET qty_resto = CASE v_tx.location WHEN 'RESTO' THEN coalesce(b.qty_resto,0) + v_movement.qty ELSE b.qty_resto END,
          qty_central = CASE v_tx.location WHEN 'CENTRAL' THEN coalesce(b.qty_central,0) + v_movement.qty ELSE b.qty_central END,
          updated_at = now()
      WHERE b.id = v_movement.batch_id AND b.tenant_id = p_tenant_id AND b.branch_id = v_tx.branch_id
        AND b.material_id = v_tx.material_id AND lower(coalesce(b.status, 'active')) = 'active'
        AND b.lot_qty_verified IS TRUE AND coalesce(b.expired_date, b.expiry_date) IS NOT NULL;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Lot asal waste tidak tersedia untuk pembatalan.' USING ERRCODE = '22023';
      END IF;
      UPDATE public.material_lot_movements_v4 SET reversed_at = now() WHERE id = v_movement.id;
      v_restored := v_restored + v_movement.qty;
    END LOOP;
    IF v_restored IS DISTINCT FROM v_quantity THEN
      RAISE EXCEPTION 'Rincian lot asal waste tidak lengkap. Rekonsiliasi lot sebelum pembatalan.' USING ERRCODE = '22023';
    END IF;
  END IF;

  UPDATE public.materials m
  SET qty_resto = CASE v_tx.location WHEN 'RESTO' THEN coalesce(m.qty_resto,0) + v_quantity ELSE m.qty_resto END,
      qty_central = CASE v_tx.location WHEN 'CENTRAL' THEN coalesce(m.qty_central,0) + v_quantity ELSE m.qty_central END,
      updated_at = now()
  WHERE m.id = v_tx.material_id RETURNING * INTO v_material;
  IF v_tracked THEN
    PERFORM public.assert_waste_lot_balance_v19(v_material, v_tx.location);
  END IF;
  UPDATE public.transactions SET is_reversed = true, updated_at = now() WHERE id = v_tx.id;

  IF v_tx.source_record_id IS NOT NULL THEN
    UPDATE public.waste_logs l SET reversed_at = now()
    WHERE l.id = v_tx.source_record_id::uuid AND l.tenant_id = p_tenant_id AND l.branch_id = v_tx.branch_id
      AND l.material_id = v_tx.material_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Sumber catatan waste tidak tersedia untuk pembatalan.' USING ERRCODE = '22023';
    END IF;
  END IF;

  INSERT INTO public.audit_logs (tenant_id, user_id, actor_name, action, description, table_name, record_id, details)
  VALUES (p_tenant_id, v_actor, (SELECT name FROM public.users WHERE id = v_actor),
    'CANCEL_WASTE', 'Catatan waste dibatalkan dan stok dikembalikan.', 'transactions', v_tx.id,
    jsonb_build_object('branch_id', v_tx.branch_id, 'material_id', v_tx.material_id, 'quantity', v_quantity,
      'location', v_tx.location, 'reason', btrim(p_reason)));

  RETURN jsonb_build_object('success', true, 'duplicate', false, 'transaction_id', v_tx.id);
END;
$function$;

REVOKE ALL ON FUNCTION public.assert_waste_lot_balance_v19(public.materials,public.stock_location) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.atomic_record_waste_v19(uuid,bigint,numeric,text,text,date,text,uuid,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.atomic_cancel_waste_v19(uuid,uuid,bigint,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.atomic_record_waste_v19(uuid,bigint,numeric,text,text,date,text,uuid,text),
  public.atomic_cancel_waste_v19(uuid,uuid,bigint,text) TO authenticated;
NOTIFY pgrst, 'reload schema';

COMMIT;
