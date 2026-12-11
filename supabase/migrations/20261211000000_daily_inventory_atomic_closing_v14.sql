BEGIN;

-- v3 and v4 write actual usage explicitly. Keep existing values when converting legacy schemas.
ALTER TABLE public.daily_inventory_items
  ALTER COLUMN terpakai_qty DROP EXPRESSION IF EXISTS,
  ALTER COLUMN terpakai_qty SET DEFAULT 0;

-- Preserve the v6 manual-IN and lot posting rules while using the explicit session branch.
CREATE OR REPLACE FUNCTION public.save_daily_inventory_atomic_v14(
  p_tenant_id uuid,
  p_branch_id uuid,
  p_date date,
  p_location text,
  p_items jsonb,
  p_is_closing boolean
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_location public.stock_location;
  v_user_id uuid := auth.uid();
  v_item jsonb;
  v_lot jsonb;
  v_material public.materials%ROWTYPE;
  v_material_id bigint;
  v_manual_in numeric(16,4);
  v_existing_in numeric(16,4);
  v_delta numeric(16,4);
  v_current_qty numeric(16,4);
  v_unit_cost numeric(16,4);
  v_request_key text;
  v_batch_key text;
  v_source_record_id text;
  v_lot_key text;
  v_batch_no text;
  v_expiry_date date;
  v_lot_qty numeric(16,4);
  v_lot_sum numeric(16,4);
  v_lots jsonb;
  v_result jsonb;
  v_header_id bigint;
  v_header_status text;
  v_locked_material_count integer;
  v_existing_batch record;
  v_here_qty numeric(16,4);
  v_other_qty numeric(16,4);
  v_batch_qty numeric(16,4);
  v_existing_expiry date;
  v_existing_batch_no text;
BEGIN
  IF v_user_id IS NULL OR p_tenant_id IS NULL
    OR (public.bv2_auth_tenant_id() IS DISTINCT FROM p_tenant_id AND NOT public.bv2_is_superadmin()) THEN
    RAISE EXCEPTION 'Akses tenant ditolak.' USING ERRCODE = '42501';
  END IF;
  IF p_branch_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.branches b WHERE b.id = p_branch_id AND b.tenant_id = p_tenant_id
  ) THEN
    RAISE EXCEPTION 'Cabang inventaris tidak valid.' USING ERRCODE = '42501';
  END IF;
  PERFORM public.bv2_assert_branch_access(p_branch_id);
  IF p_is_closing IS NULL THEN RAISE EXCEPTION 'Mode penyimpanan inventaris wajib diisi.'; END IF;
  IF p_date IS NULL THEN RAISE EXCEPTION 'Tanggal inventaris wajib diisi.'; END IF;
  IF upper(COALESCE(p_location,'')) NOT IN ('RESTO','CENTRAL') THEN RAISE EXCEPTION 'Lokasi inventaris tidak valid.'; END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items)=0 THEN
    RAISE EXCEPTION 'Data item inventaris harus berupa array yang tidak kosong.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_items) x
    GROUP BY (x->>'material_id') HAVING count(*) > 1
  ) THEN RAISE EXCEPTION 'Ada material duplikat dalam satu pengiriman Daily Inventory.'; END IF;

  v_location := upper(p_location)::public.stock_location;
  PERFORM pg_advisory_xact_lock(
    hashtext(p_tenant_id::text),
    hashtext(p_branch_id::text || ':' || p_date::text || ':' || v_location::text)
  );

  SELECT h.status INTO v_header_status
  FROM public.daily_inventories h
  WHERE h.tenant_id = p_tenant_id AND h.branch_id = p_branch_id
    AND h.date = p_date AND h.location = v_location
  FOR UPDATE;
  IF lower(v_header_status) IN ('verified', 'closed') THEN
    RAISE EXCEPTION 'EOD tanggal % lokasi % sudah terkunci.', p_date, v_location;
  END IF;

  PERFORM 1 FROM public.materials m
  WHERE m.tenant_id = p_tenant_id AND m.branch_id = p_branch_id
    AND m.id IN (SELECT (x->>'material_id')::bigint FROM jsonb_array_elements(p_items) x)
  ORDER BY m.id
  FOR UPDATE;
  GET DIAGNOSTICS v_locked_material_count = ROW_COUNT;
  IF v_locked_material_count <> jsonb_array_length(p_items) THEN
    RAISE EXCEPTION 'Setiap material inventaris harus unik dan berasal dari cabang aktif.';
  END IF;

  IF p_is_closing THEN
    FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) ORDER BY (value->>'material_id')::bigint LOOP
      v_material_id := NULLIF(v_item->>'material_id','')::bigint;
      IF v_material_id IS NULL THEN RAISE EXCEPTION 'Setiap baris wajib memiliki material_id.'; END IF;
      SELECT * INTO v_material FROM public.materials m
      WHERE m.id=v_material_id AND m.tenant_id=p_tenant_id AND m.branch_id=p_branch_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'Material % tidak ditemukan pada tenant ini.',v_material_id; END IF;

      v_manual_in := COALESCE(NULLIF(v_item->>'manual_in_qty','')::numeric,0);
      IF v_manual_in < 0 THEN RAISE EXCEPTION 'IN tambahan tidak boleh negatif untuk material %.',v_material.name; END IF;
      v_lots := COALESCE(v_item->'manual_in_lots','[]'::jsonb);
      IF jsonb_typeof(v_lots) IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Rincian lot IN untuk % harus berupa daftar lot.',v_material.name;
      END IF;

      IF COALESCE(v_material.expiry_tracking_enabled,false) AND v_manual_in > 0 THEN
        IF jsonb_array_length(v_lots)=0 THEN
          RAISE EXCEPTION 'Material % melacak expired date. Tambahkan minimal satu rincian lot di kolom IN.',v_material.name;
        END IF;
        v_lot_sum := 0;
        FOR v_lot IN SELECT value FROM jsonb_array_elements(v_lots) LOOP
          v_lot_key := NULLIF(btrim(v_lot->>'lot_key'),'');
          v_expiry_date := NULLIF(v_lot->>'expiry_date','')::date;
          v_lot_qty := COALESCE(NULLIF(v_lot->>'qty','')::numeric,0);
          IF v_lot_key IS NULL OR v_expiry_date IS NULL OR v_lot_qty <= 0 THEN
            RAISE EXCEPTION 'Setiap lot IN untuk % wajib punya lot_key, expired date, dan qty positif.',v_material.name;
          END IF;
          IF EXISTS (
            SELECT 1 FROM jsonb_array_elements(v_lots) other
            WHERE other.value->>'lot_key'=v_lot_key
            GROUP BY (other.value->>'lot_key') HAVING count(*) > 1
          ) THEN RAISE EXCEPTION 'Ada lot_key ganda untuk material %.',v_material.name; END IF;
          v_lot_sum := v_lot_sum + v_lot_qty;
        END LOOP;
        IF abs(v_lot_sum-v_manual_in) > 0.0001 THEN
          RAISE EXCEPTION 'Total lot IN untuk % (%) tidak sama dengan total IN (%).',v_material.name,v_lot_sum,v_manual_in;
        END IF;
      ELSIF jsonb_array_length(v_lots)>0 AND NOT COALESCE(v_material.expiry_tracking_enabled,false) THEN
        RAISE EXCEPTION 'Material % tidak mengaktifkan expiry tracking; hapus rincian lot atau aktifkan kebijakan expiry di master material.',v_material.name;
      END IF;

      v_request_key := 'daily-manual-in:' || p_date::text || ':' || v_location::text || ':' || v_material_id::text;
      v_existing_in := 0;
      SELECT COALESCE(t.qty,0) INTO v_existing_in
      FROM public.transactions t
      WHERE t.tenant_id=p_tenant_id AND t.branch_id=p_branch_id AND t.idempotency_key=v_request_key AND COALESCE(t.is_reversed,false)=false
      FOR UPDATE;
      IF NOT FOUND THEN v_existing_in := 0; END IF;
      v_delta := v_manual_in-v_existing_in;

      SELECT mlc.average_unit_cost INTO v_unit_cost
      FROM public.material_location_costs mlc
      WHERE mlc.tenant_id=p_tenant_id AND mlc.branch_id=p_branch_id AND mlc.material_id=v_material_id AND mlc.location=v_location;
      v_unit_cost := GREATEST(COALESCE(v_unit_cost,v_material.avg_cost,v_material.new_price,v_material.price,0),0);

      IF abs(v_delta)>0.0001 THEN
        IF v_manual_in>0 THEN
          INSERT INTO public.transactions (
            tenant_id,branch_id,date,material_id,type,location,qty,amount,notes,created_by,
            unit_cost_snapshot,source_module,source_record_id,idempotency_key,is_reversed
          ) VALUES (
            p_tenant_id,p_branch_id,p_date,v_material_id,'IN',v_location,v_manual_in,v_manual_in*v_unit_cost,
            'IN tambahan Daily Inventory ['||p_date::text||'] '||COALESCE(v_material.name,v_material_id::text),
            v_user_id,v_unit_cost,'daily_inventory_manual_in',p_date::text||':'||v_location::text||':'||v_material_id::text,
            v_request_key,false
          )
          ON CONFLICT (tenant_id,idempotency_key) DO UPDATE SET
            date=EXCLUDED.date,qty=EXCLUDED.qty,amount=EXCLUDED.amount,notes=EXCLUDED.notes,
            created_by=EXCLUDED.created_by,unit_cost_snapshot=EXCLUDED.unit_cost_snapshot,
            source_module=EXCLUDED.source_module,source_record_id=EXCLUDED.source_record_id,
            is_reversed=false,updated_at=now()
          WHERE transactions.branch_id = EXCLUDED.branch_id;
          IF NOT FOUND THEN
            RAISE EXCEPTION 'Transaksi IN lama untuk % tercatat pada cabang lain.', v_material.name
              USING ERRCODE = '42501';
          END IF;
        ELSE
          UPDATE public.transactions SET is_reversed=true,updated_at=now(),
            notes=COALESCE(notes,'')||' [IN tambahan dinolkan saat closing ulang]'
          WHERE tenant_id=p_tenant_id AND branch_id=p_branch_id AND idempotency_key=v_request_key AND COALESCE(is_reversed,false)=false;
        END IF;

        v_current_qty := CASE WHEN v_location='RESTO' THEN COALESCE(v_material.qty_resto,0) ELSE COALESCE(v_material.qty_central,0) END;
        IF v_current_qty+v_delta < -0.0001 THEN
          RAISE EXCEPTION 'IN tambahan untuk % mengurangi saldo di bawah nol. Periksa saldo master sebelum closing.',v_material.name;
        END IF;
        IF v_location='RESTO' THEN
          UPDATE public.materials SET qty_resto=GREATEST(COALESCE(qty_resto,0)+v_delta,0),updated_at=now()
          WHERE id=v_material_id AND tenant_id=p_tenant_id AND branch_id=p_branch_id;
        ELSE
          UPDATE public.materials SET qty_central=GREATEST(COALESCE(qty_central,0)+v_delta,0),updated_at=now()
          WHERE id=v_material_id AND tenant_id=p_tenant_id AND branch_id=p_branch_id;
        END IF;
      ELSIF v_manual_in=0 THEN
        UPDATE public.transactions SET is_reversed=true,updated_at=now()
        WHERE tenant_id=p_tenant_id AND branch_id=p_branch_id AND idempotency_key=v_request_key AND COALESCE(is_reversed,false)=false;
      END IF;

      -- Each expiry-tracked manual IN quantity is split into idempotent lot rows.
      -- Existing rows keep their current balances when metadata is unchanged, so a re-close
      -- cannot silently refill a lot that was already consumed.
      IF COALESCE(v_material.expiry_tracking_enabled,false) THEN
        FOR v_existing_batch IN
          SELECT b.* FROM public.material_batches b
          WHERE b.tenant_id=p_tenant_id AND b.branch_id=p_branch_id AND b.material_id=v_material_id
            AND b.source_module='daily_inventory_manual_in'
            AND b.source_record_id LIKE v_request_key||':lot:%'
            AND NOT EXISTS (
              SELECT 1 FROM jsonb_array_elements(v_lots) x
              WHERE x.value->>'lot_key'=split_part(b.source_record_id,':lot:',2)
            )
          FOR UPDATE
        LOOP
          v_here_qty := CASE WHEN v_location='RESTO' THEN COALESCE(v_existing_batch.qty_resto,0) ELSE COALESCE(v_existing_batch.qty_central,0) END;
          v_other_qty := CASE WHEN v_location='RESTO' THEN COALESCE(v_existing_batch.qty_central,0) ELSE COALESCE(v_existing_batch.qty_resto,0) END;
          IF v_here_qty > 0.0001 OR v_other_qty > 0.0001 THEN
            RAISE EXCEPTION 'Lot % untuk % sudah memiliki saldo. Lot yang sudah masuk stok tidak bisa dihapus dari closing; gunakan koreksi/penyesuaian dengan alasan.',v_existing_batch.batch_no,v_material.name;
          END IF;
          UPDATE public.material_batches SET status='inactive',quantity=0,qty_resto=0,qty_central=0,updated_at=now()
          WHERE id=v_existing_batch.id AND tenant_id=p_tenant_id AND branch_id=p_branch_id;
        END LOOP;

        FOR v_lot IN SELECT value FROM jsonb_array_elements(v_lots) LOOP
          v_lot_key := NULLIF(btrim(v_lot->>'lot_key'),'');
          v_expiry_date := NULLIF(v_lot->>'expiry_date','')::date;
          v_lot_qty := COALESCE(NULLIF(v_lot->>'qty','')::numeric,0);
          IF v_manual_in=0 THEN
            RAISE EXCEPTION 'Rincian lot tidak boleh tersisa ketika total IN material % adalah nol.',v_material.name;
          END IF;
          v_batch_no := COALESCE(NULLIF(btrim(v_lot->>'batch_no'),''),'DI-'||to_char(p_date,'YYYYMMDD')||'-'||v_material_id||'-'||left(replace(v_lot_key,'-',''),8));
          v_batch_key := v_request_key||':lot:'||v_lot_key;
          v_source_record_id := v_batch_key;

          SELECT b.* INTO v_existing_batch FROM public.material_batches b
          WHERE b.tenant_id=p_tenant_id AND b.branch_id=p_branch_id AND b.idempotency_key=v_batch_key FOR UPDATE;
          IF FOUND THEN
            v_here_qty := CASE WHEN v_location='RESTO' THEN COALESCE(v_existing_batch.qty_resto,0) ELSE COALESCE(v_existing_batch.qty_central,0) END;
            v_other_qty := CASE WHEN v_location='RESTO' THEN COALESCE(v_existing_batch.qty_central,0) ELSE COALESCE(v_existing_batch.qty_resto,0) END;
            IF (COALESCE(v_existing_batch.quantity,0) IS DISTINCT FROM v_lot_qty
                OR COALESCE(v_existing_batch.expired_date,v_existing_batch.expiry_date) IS DISTINCT FROM v_expiry_date
                OR COALESCE(NULLIF(v_existing_batch.batch_no,''),NULLIF(v_existing_batch.batch_number,''),'') IS DISTINCT FROM COALESCE(NULLIF(btrim(v_lot->>'batch_no'),''),v_batch_no))
              AND (abs(v_here_qty-COALESCE(v_existing_batch.quantity,0))>0.0001 OR v_other_qty>0.0001) THEN
              RAISE EXCEPTION 'Lot % untuk % sudah dipakai/ditransfer. Jumlah, batch, atau expired date tidak dapat diubah; buat penyesuaian baru.',v_existing_batch.batch_no,v_material.name;
            END IF;
            IF abs(v_here_qty-COALESCE(v_existing_batch.quantity,0))<=0.0001 AND v_other_qty<=0.0001 THEN
              v_here_qty := v_lot_qty;
            END IF;
            UPDATE public.material_batches SET
              batch_no=v_batch_no,batch_number=v_batch_no,expiry_date=v_expiry_date,expired_date=v_expiry_date,
              quantity=v_lot_qty,location=v_location::text,received_at=p_date,status='active',lot_qty_verified=true,
              qty_resto=CASE WHEN v_location='RESTO' THEN v_here_qty ELSE 0 END,
              qty_central=CASE WHEN v_location='CENTRAL' THEN v_here_qty ELSE 0 END,
              source_module='daily_inventory_manual_in',source_record_id=v_source_record_id,updated_at=now()
            WHERE id=v_existing_batch.id AND tenant_id=p_tenant_id AND branch_id=p_branch_id;
          ELSE
            INSERT INTO public.material_batches (
              tenant_id,branch_id,material_id,batch_no,batch_number,expiry_date,expired_date,quantity,location,received_at,status,
              qty_resto,qty_central,lot_qty_verified,source_module,source_record_id,idempotency_key,created_at,updated_at
            ) VALUES (
              p_tenant_id,p_branch_id,v_material_id,v_batch_no,v_batch_no,v_expiry_date,v_expiry_date,v_lot_qty,v_location::text,p_date,'active',
              CASE WHEN v_location='RESTO' THEN v_lot_qty ELSE 0 END,
              CASE WHEN v_location='CENTRAL' THEN v_lot_qty ELSE 0 END,
              true,'daily_inventory_manual_in',v_source_record_id,v_batch_key,now(),now()
            );
          END IF;
        END LOOP;
      END IF;
    END LOOP;
  END IF;

  v_result := public.atomic_save_daily_inventory_v4(p_tenant_id,p_date,p_location,p_items,p_is_closing,v_user_id);
  v_header_id := NULLIF(v_result->>'inventory_id','')::bigint;
  SELECT h.status INTO v_header_status
  FROM public.daily_inventories h
  WHERE h.id = v_header_id AND h.tenant_id = p_tenant_id AND h.branch_id = p_branch_id
    AND h.date = p_date AND h.location = v_location;
  IF NOT FOUND OR v_header_status IS NULL
    OR (p_is_closing AND v_header_status NOT IN ('verified', 'closed'))
    OR (NOT p_is_closing AND v_header_status <> 'draft') THEN
    RAISE EXCEPTION 'Status atau cabang sesi Daily Inventory tidak sesuai setelah disimpan.';
  END IF;

  UPDATE public.daily_inventory_items i
  SET manual_in_qty=COALESCE(NULLIF(x.value->>'manual_in_qty','')::numeric,0),
      manual_in_lots=COALESCE(x.value->'manual_in_lots','[]'::jsonb)
  FROM jsonb_array_elements(p_items) x
  WHERE i.inventory_id=v_header_id AND i.material_id=(x.value->>'material_id')::bigint;

  RETURN v_result || jsonb_build_object('version',14,'branch_id',p_branch_id,'status',v_header_status,'manual_in_saved',true,'manual_in_posted',p_is_closing,'manual_in_lot_tracking',true);
END;
$function$;

REVOKE ALL ON FUNCTION public.save_daily_inventory_atomic_v14(uuid,uuid,date,text,jsonb,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_daily_inventory_atomic_v14(uuid,uuid,date,text,jsonb,boolean) TO authenticated;

COMMIT;
