-- =============================================================================
-- BARVENTIS — DEPLOY KE SUPABASE SQL EDITOR
-- Jalankan file ini SATU KALI di: Supabase Dashboard → SQL Editor → New Query
-- Urutan sudah benar; jangan ubah urutan blok.
--
-- Covers:
--   P0 → SEC-07, FUNC-01, SEC-01, SEC-02, SEC-03, FUNC-03
--   P1 → SEC-04 + RPC reverse_transaction_entry
-- =============================================================================


-- ─────────────────────────────────────────────────────────────────────────────
-- BAGIAN 1: FUNGSI HELPER (PREREQUISITE — harus jalan duluan)
-- SEC-07: is_super_admin() dan get_auth_tenant_id() dipanggil di 30+ policy
--         tapi tidak pernah ada di repo. Definisikan sebagai alias.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.bv2_is_superadmin()
$$;

CREATE OR REPLACE FUNCTION public.get_auth_tenant_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.bv2_auth_tenant_id()
$$;


-- ─────────────────────────────────────────────────────────────────────────────
-- BAGIAN 2: FUNC-01 — Perbaiki fungsi role
-- bv2_is_admin() tidak mengenali 'Admin / Owner' (role utama di DB produksi).
-- bv2_is_superadmin() tidak mengenali 'Super Admin' (enum DB) maupun 'SuperAdmin'.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.bv2_is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT COALESCE(
    lower(public.bv2_auth_role()) IN (
      'owner',
      'admin',
      'admin / owner',
      'supervisor'
    ),
    false
  )
$$;

CREATE OR REPLACE FUNCTION public.bv2_is_superadmin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT COALESCE(
    lower(public.bv2_auth_role()) IN (
      'superadmin',
      'super_admin',
      'super admin'
    ),
    false
  )
$$;

-- Sync alias is_super_admin setelah bv2_is_superadmin diperbarui
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.bv2_is_superadmin()
$$;


-- ─────────────────────────────────────────────────────────────────────────────
-- BAGIAN 3: SEC-01 — Tutup tabel invitations
-- invitations_select_policy  → USING=true (semua orang bisa baca semua token!)
-- invitations_update_policy  → USING=true WITH CHECK=true (semua orang bisa update!)
-- ─────────────────────────────────────────────────────────────────────────────

DROP POLICY IF EXISTS "invitations_select_policy" ON public.invitations;
DROP POLICY IF EXISTS "invitations_update_policy" ON public.invitations;
DROP POLICY IF EXISTS "invitations_update_by_token" ON public.invitations;

-- Policy update baru: hanya token yang cocok dengan header x-invite-token
CREATE POLICY "invitations_update_by_token" ON public.invitations
  FOR UPDATE TO public
  USING (token = (current_setting('request.header.x-invite-token', true))::uuid)
  WITH CHECK (token = (current_setting('request.header.x-invite-token', true))::uuid);


-- ─────────────────────────────────────────────────────────────────────────────
-- BAGIAN 4: SEC-02 — Kunci RPC lama yang bisa lintas-tenant
-- adjust_material_stock dan atomic_deduct_fefo: SECURITY DEFINER, nol auth check,
-- nol REVOKE → caller bisa pakai p_tenant_id tenant lain.
-- ─────────────────────────────────────────────────────────────────────────────

REVOKE EXECUTE ON FUNCTION public.adjust_material_stock(bigint, uuid, text, text, numeric, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.adjust_material_stock(bigint, uuid, text, text, numeric, text)
  TO authenticated;

REVOKE EXECUTE ON FUNCTION public.atomic_deduct_fefo(uuid, bigint, numeric, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.atomic_deduct_fefo(uuid, bigint, numeric, text)
  TO authenticated;

-- Rewrite adjust_material_stock dengan auth guard
CREATE OR REPLACE FUNCTION public.adjust_material_stock(
  p_material_id bigint,
  p_tenant_id uuid,
  p_type text,
  p_location text,
  p_qty numeric,
  p_notes text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_caller_tenant uuid;
  v_mat record;
  v_safe_type public.transaction_type;
  v_safe_loc public.stock_location;
  v_tx_qty numeric := p_qty;
  v_unit_cost numeric := 0;
BEGIN
  v_caller_tenant := (SELECT u.tenant_id FROM public.users u WHERE u.id = auth.uid());
  IF v_caller_tenant IS NULL THEN
    RAISE EXCEPTION 'Akses ditolak: tidak terautentikasi.';
  END IF;
  IF v_caller_tenant <> p_tenant_id AND NOT public.bv2_is_superadmin() THEN
    RAISE EXCEPTION 'Akses ditolak: tenant tidak cocok.';
  END IF;

  IF UPPER(p_location) = 'CENTRAL' THEN
    v_safe_loc := 'CENTRAL'::public.stock_location;
  ELSE
    v_safe_loc := 'RESTO'::public.stock_location;
  END IF;

  BEGIN
    v_safe_type := p_type::public.transaction_type;
  EXCEPTION WHEN OTHERS THEN
    v_safe_type := 'OUT'::public.transaction_type;
  END;

  SELECT * INTO v_mat FROM public.materials
  WHERE id = p_material_id AND tenant_id = p_tenant_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Material tidak ditemukan.';
  END IF;

  v_unit_cost := COALESCE(NULLIF(v_mat.avg_cost, 0), v_mat.price, 0);

  IF v_safe_type = 'OPNAME_ADJ' THEN
    IF v_safe_loc = 'CENTRAL' THEN
      v_tx_qty := p_qty - COALESCE(v_mat.qty_central, 0);
      UPDATE public.materials SET qty_central = GREATEST(0, p_qty), updated_at = now()
        WHERE id = p_material_id AND tenant_id = p_tenant_id RETURNING * INTO v_mat;
    ELSE
      v_tx_qty := p_qty - COALESCE(v_mat.qty_resto, 0);
      UPDATE public.materials SET qty_resto = GREATEST(0, p_qty), updated_at = now()
        WHERE id = p_material_id AND tenant_id = p_tenant_id RETURNING * INTO v_mat;
    END IF;
  ELSIF v_safe_type = 'IN' THEN
    v_tx_qty := ABS(p_qty);
    IF v_safe_loc = 'CENTRAL' THEN
      UPDATE public.materials SET qty_central = qty_central + v_tx_qty, updated_at = now()
        WHERE id = p_material_id AND tenant_id = p_tenant_id RETURNING * INTO v_mat;
    ELSE
      UPDATE public.materials SET qty_resto = qty_resto + v_tx_qty, updated_at = now()
        WHERE id = p_material_id AND tenant_id = p_tenant_id RETURNING * INTO v_mat;
    END IF;
  ELSE
    v_tx_qty := -ABS(p_qty);
    IF v_safe_loc = 'CENTRAL' THEN
      UPDATE public.materials SET qty_central = GREATEST(0, qty_central - ABS(p_qty)), updated_at = now()
        WHERE id = p_material_id AND tenant_id = p_tenant_id RETURNING * INTO v_mat;
    ELSE
      UPDATE public.materials SET qty_resto = GREATEST(0, qty_resto - ABS(p_qty)), updated_at = now()
        WHERE id = p_material_id AND tenant_id = p_tenant_id RETURNING * INTO v_mat;
    END IF;
  END IF;

  INSERT INTO public.transactions (
    tenant_id, date, material_id, type, location, qty, amount, notes, unit_cost_snapshot, created_at
  ) VALUES (
    p_tenant_id, CURRENT_DATE, p_material_id, v_safe_type, v_safe_loc,
    v_tx_qty, ABS(v_tx_qty) * v_unit_cost, p_notes, v_unit_cost, now()
  );

  RETURN row_to_json(v_mat)::jsonb;
END;
$$;

-- Rewrite atomic_deduct_fefo dengan auth guard
CREATE OR REPLACE FUNCTION public.atomic_deduct_fefo(
    p_tenant_id uuid,
    p_material_id bigint,
    p_qty_to_deduct numeric,
    p_location text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_caller_tenant uuid;
    v_batch record;
    v_remaining numeric := p_qty_to_deduct;
    v_deducted_from_batch numeric;
BEGIN
  v_caller_tenant := (SELECT u.tenant_id FROM public.users u WHERE u.id = auth.uid());
  IF v_caller_tenant IS NULL THEN
    RAISE EXCEPTION 'Akses ditolak: tidak terautentikasi.';
  END IF;
  IF v_caller_tenant <> p_tenant_id AND NOT public.bv2_is_superadmin() THEN
    RAISE EXCEPTION 'Akses ditolak: tenant tidak cocok.';
  END IF;

  FOR v_batch IN
      SELECT * FROM public.material_batches
      WHERE material_id = p_material_id
        AND tenant_id = p_tenant_id
        AND status IN ('ACTIVE', 'active')
        AND ( (p_location = 'RESTO' AND qty_resto > 0) OR (p_location = 'CENTRAL' AND qty_central > 0) )
      ORDER BY expired_date ASC
      FOR UPDATE
  LOOP
      IF v_remaining <= 0 THEN EXIT; END IF;

      IF p_location = 'RESTO' THEN
          v_deducted_from_batch := LEAST(v_batch.qty_resto, v_remaining);
          UPDATE public.material_batches SET qty_resto = qty_resto - v_deducted_from_batch WHERE id = v_batch.id;
      ELSE
          v_deducted_from_batch := LEAST(v_batch.qty_central, v_remaining);
          UPDATE public.material_batches SET qty_central = qty_central - v_deducted_from_batch WHERE id = v_batch.id;
      END IF;

      v_remaining := v_remaining - v_deducted_from_batch;
  END LOOP;

  IF p_location = 'RESTO' THEN
      UPDATE public.materials SET qty_resto = qty_resto - (p_qty_to_deduct - v_remaining)
        WHERE id = p_material_id AND tenant_id = p_tenant_id;
  ELSE
      UPDATE public.materials SET qty_central = qty_central - (p_qty_to_deduct - v_remaining)
        WHERE id = p_material_id AND tenant_id = p_tenant_id;
  END IF;

  IF v_remaining > 0 THEN
      IF p_location = 'RESTO' THEN
          UPDATE public.materials SET qty_resto = qty_resto - v_remaining WHERE id = p_material_id AND tenant_id = p_tenant_id;
      ELSE
          UPDATE public.materials SET qty_central = qty_central - v_remaining WHERE id = p_material_id AND tenant_id = p_tenant_id;
      END IF;
  END IF;

  RETURN jsonb_build_object('success', true, 'unfulfilled_qty', v_remaining);
END;
$$;


-- ─────────────────────────────────────────────────────────────────────────────
-- BAGIAN 5: SEC-03 — Perbaiki market_lists dan market_list_items lintas-tenant
-- Policy lama: auth.role() = 'authenticated' (tanpa filter tenant sama sekali).
-- market_list_items bahkan tidak punya kolom tenant_id.
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.market_list_items
  ADD COLUMN IF NOT EXISTS tenant_id uuid;

UPDATE public.market_list_items mli
SET tenant_id = ml.tenant_id
FROM public.market_lists ml
WHERE mli.market_list_id = ml.id
  AND mli.tenant_id IS NULL;

DROP POLICY IF EXISTS "Allow authenticated access" ON public.market_lists;
DROP POLICY IF EXISTS "Allow authenticated access" ON public.market_list_items;
DROP POLICY IF EXISTS "market_lists_tenant_access" ON public.market_lists;
DROP POLICY IF EXISTS "market_list_items_tenant_access" ON public.market_list_items;

CREATE POLICY "market_lists_tenant_access" ON public.market_lists
  FOR ALL TO authenticated
  USING (tenant_id = public.get_auth_tenant_id() OR public.is_super_admin())
  WITH CHECK (tenant_id = public.get_auth_tenant_id() OR public.is_super_admin());

CREATE POLICY "market_list_items_tenant_access" ON public.market_list_items
  FOR ALL TO authenticated
  USING (tenant_id = public.get_auth_tenant_id() OR public.is_super_admin())
  WITH CHECK (tenant_id = public.get_auth_tenant_id() OR public.is_super_admin());


-- ─────────────────────────────────────────────────────────────────────────────
-- BAGIAN 6: FUNC-03 — Rewrite complete_opname_atomic
-- Bug lama: parameter uuid (harusnya bigint), kolom system_qty (harusnya book_qty),
-- enum 'STOCK_ADJUSTMENT' (harusnya 'OPNAME_ADJ'), dan tidak cek status sebelumnya.
-- ─────────────────────────────────────────────────────────────────────────────

DROP FUNCTION IF EXISTS public.complete_opname_atomic(uuid, uuid, text, uuid);
DROP FUNCTION IF EXISTS public.complete_opname_atomic(bigint, uuid, text, uuid);

CREATE OR REPLACE FUNCTION public.complete_opname_atomic(
  p_opname_id bigint,
  p_tenant_id uuid,
  p_location text,
  p_user_id uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_opname record;
  v_item record;
  v_diff numeric;
  v_adj_count int := 0;
  v_safe_loc public.stock_location;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Akses ditolak: tidak terautentikasi.';
  END IF;

  IF UPPER(p_location) = 'CENTRAL' THEN
    v_safe_loc := 'CENTRAL'::public.stock_location;
  ELSE
    v_safe_loc := 'RESTO'::public.stock_location;
  END IF;

  SELECT * INTO v_opname
  FROM public.stock_opnames
  WHERE id = p_opname_id AND tenant_id = p_tenant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Opname tidak ditemukan.';
  END IF;

  IF v_opname.status = 'APPROVED'::public.opname_status THEN
    RAISE EXCEPTION 'Opname sudah APPROVED; tidak boleh diproses ulang.';
  END IF;

  UPDATE public.stock_opnames
  SET status = 'APPROVED'::public.opname_status,
      approved_by = p_user_id,
      approved_at = now(),
      updated_at = now()
  WHERE id = p_opname_id AND tenant_id = p_tenant_id;

  FOR v_item IN
    SELECT material_id, book_qty, physical_qty, notes
    FROM public.stock_opname_items
    WHERE opname_id = p_opname_id
  LOOP
    v_diff := COALESCE(v_item.physical_qty, v_item.book_qty) - v_item.book_qty;

    IF v_diff <> 0 THEN
      INSERT INTO public.transactions (
        tenant_id, date, material_id, type, location, qty, amount, notes, created_by, created_at
      ) VALUES (
        p_tenant_id,
        CURRENT_DATE,
        v_item.material_id,
        'OPNAME_ADJ'::public.transaction_type,
        v_safe_loc,
        v_diff,
        0,
        'Opname Finalisasi: ' || p_opname_id::text || COALESCE(' - ' || v_item.notes, ''),
        p_user_id,
        now()
      );

      IF v_safe_loc = 'RESTO'::public.stock_location THEN
        UPDATE public.materials
        SET qty_resto = qty_resto + v_diff, updated_at = now()
        WHERE id = v_item.material_id AND tenant_id = p_tenant_id;
      ELSE
        UPDATE public.materials
        SET qty_central = qty_central + v_diff, updated_at = now()
        WHERE id = v_item.material_id AND tenant_id = p_tenant_id;
      END IF;

      v_adj_count := v_adj_count + 1;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('adjustments_made', v_adj_count);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.complete_opname_atomic(bigint, uuid, text, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_opname_atomic(bigint, uuid, text, uuid)
  TO authenticated;


-- ─────────────────────────────────────────────────────────────────────────────
-- BAGIAN 7: SEC-04 — Proteksi ledger (transactions + audit_logs)
-- Policy lama tenant_update membolehkan UPDATE langsung oleh siapa saja.
-- Tambah RESTRICTIVE policy yang menolak UPDATE/DELETE kecuali SuperAdmin.
-- Sediakan RPC reverse_transaction_entry untuk koreksi yang sah.
-- ─────────────────────────────────────────────────────────────────────────────

DROP POLICY IF EXISTS "tenant_update" ON public.transactions;
DROP POLICY IF EXISTS "transactions_no_update" ON public.transactions;
DROP POLICY IF EXISTS "transactions_no_delete" ON public.transactions;

CREATE POLICY "transactions_no_update" ON public.transactions
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (public.is_super_admin());

CREATE POLICY "transactions_no_delete" ON public.transactions
  AS RESTRICTIVE FOR DELETE TO authenticated
  USING (public.is_super_admin());

DROP POLICY IF EXISTS "tenant_update" ON public.audit_logs;
DROP POLICY IF EXISTS "audit_logs_no_update" ON public.audit_logs;
DROP POLICY IF EXISTS "audit_logs_no_delete" ON public.audit_logs;

CREATE POLICY "audit_logs_no_update" ON public.audit_logs
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (public.is_super_admin());

CREATE POLICY "audit_logs_no_delete" ON public.audit_logs
  AS RESTRICTIVE FOR DELETE TO authenticated
  USING (public.is_super_admin());

DROP FUNCTION IF EXISTS public.reverse_transaction_entry(bigint, uuid, text);

CREATE OR REPLACE FUNCTION public.reverse_transaction_entry(
  p_transaction_id bigint,
  p_tenant_id uuid,
  p_reason text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_caller_tenant uuid;
  v_original record;
BEGIN
  v_caller_tenant := (SELECT u.tenant_id FROM public.users u WHERE u.id = auth.uid());
  IF v_caller_tenant IS NULL THEN
    RAISE EXCEPTION 'Akses ditolak: tidak terautentikasi.';
  END IF;
  IF v_caller_tenant <> p_tenant_id AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Akses ditolak: tenant tidak cocok.';
  END IF;
  IF NOT public.bv2_is_admin() AND NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Admin/Owner yang boleh membalik transaksi.';
  END IF;

  SELECT * INTO v_original
  FROM public.transactions
  WHERE id = p_transaction_id AND tenant_id = p_tenant_id AND is_reversed = false;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaksi tidak ditemukan atau sudah dibalik.';
  END IF;

  UPDATE public.transactions SET is_reversed = true, updated_at = now()
  WHERE id = p_transaction_id AND tenant_id = p_tenant_id;

  INSERT INTO public.transactions (
    tenant_id, date, material_id, type, location, qty, amount,
    notes, created_by, unit_cost_snapshot, is_reversed, created_at
  ) VALUES (
    p_tenant_id,
    CURRENT_DATE,
    v_original.material_id,
    v_original.type,
    v_original.location,
    -v_original.qty,
    -v_original.amount,
    'REVERSAL: ' || COALESCE(p_reason, '') || ' [ref:' || p_transaction_id || ']',
    auth.uid(),
    v_original.unit_cost_snapshot,
    false,
    now()
  );

  IF v_original.location = 'CENTRAL'::public.stock_location THEN
    UPDATE public.materials
    SET qty_central = qty_central - v_original.qty, updated_at = now()
    WHERE id = v_original.material_id AND tenant_id = p_tenant_id;
  ELSE
    UPDATE public.materials
    SET qty_resto = qty_resto - v_original.qty, updated_at = now()
    WHERE id = v_original.material_id AND tenant_id = p_tenant_id;
  END IF;

  RETURN jsonb_build_object('reversed', true, 'original_id', p_transaction_id);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.reverse_transaction_entry(bigint, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reverse_transaction_entry(bigint, uuid, text) TO authenticated;


-- ─────────────────────────────────────────────────────────────────────────────
-- SELESAI
-- Verifikasi setelah run (jalankan query ini terpisah):
--
--   SELECT proname, prosecdef,
--          has_function_privilege('anon', oid, 'EXECUTE') AS anon_ok
--   FROM pg_proc
--   WHERE pronamespace = 'public'::regnamespace
--     AND proname IN ('adjust_material_stock','atomic_deduct_fefo',
--                     'complete_opname_atomic','is_super_admin',
--                     'get_auth_tenant_id','bv2_is_admin','reverse_transaction_entry')
--   ORDER BY proname;
--
--   -- anon_ok harus FALSE untuk semua fungsi kecuali is_super_admin & get_auth_tenant_id
-- ─────────────────────────────────────────────────────────────────────────────
