-- Migration: 20261102000000_p1_ledger_protection.sql
-- SEC-04: Blokir UPDATE dan DELETE langsung pada transactions dan audit_logs
-- Ledger hanya boleh ditulis via RPC SECURITY DEFINER; koreksi lewat baris pembalik.

-- =============================================================================
-- 1. TRANSACTIONS — blokir UPDATE dan DELETE semua role kecuali SuperAdmin
--    Policy lama yang mengizinkan UPDATE: tenant_update (public, ALL tenant_id match)
--    transactions_policy (ALL, public) → tetap ada tapi PERMISSIVE, kita tambahkan
--    RESTRICTIVE yang menolak UPDATE/DELETE untuk non-superadmin.
-- =============================================================================

-- Hapus policy lama yang mengizinkan UPDATE/DELETE tanpa role check
DROP POLICY IF EXISTS "tenant_update" ON public.transactions;
DROP POLICY IF EXISTS "transactions_no_update" ON public.transactions;
DROP POLICY IF EXISTS "transactions_no_delete" ON public.transactions;

-- Policy RESTRICTIVE: blokir UPDATE oleh siapa pun kecuali SuperAdmin
CREATE POLICY "transactions_no_update" ON public.transactions
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (public.is_super_admin());

-- Policy RESTRICTIVE: blokir DELETE oleh siapa pun kecuali SuperAdmin
CREATE POLICY "transactions_no_delete" ON public.transactions
  AS RESTRICTIVE FOR DELETE TO authenticated
  USING (public.is_super_admin());

-- =============================================================================
-- 2. AUDIT LOGS — blokir UPDATE dan DELETE semua role kecuali SuperAdmin
--    Policy lama: tenant_update (public ALL), superadmin_full_access (ALL public)
--    Tambah RESTRICTIVE untuk UPDATE/DELETE.
-- =============================================================================

DROP POLICY IF EXISTS "tenant_update" ON public.audit_logs;
DROP POLICY IF EXISTS "audit_logs_no_update" ON public.audit_logs;
DROP POLICY IF EXISTS "audit_logs_no_delete" ON public.audit_logs;

CREATE POLICY "audit_logs_no_update" ON public.audit_logs
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (public.is_super_admin());

CREATE POLICY "audit_logs_no_delete" ON public.audit_logs
  AS RESTRICTIVE FOR DELETE TO authenticated
  USING (public.is_super_admin());

-- =============================================================================
-- 3. RPC: reverse_transaction_entry
--    Koreksi sah dilakukan lewat baris pembalik (reversal), bukan UPDATE/DELETE.
--    Hanya Admin/Owner atau SuperAdmin yang boleh memanggil reversal.
-- =============================================================================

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
  -- Auth guard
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

  -- Ambil transaksi asli
  SELECT * INTO v_original
  FROM public.transactions
  WHERE id = p_transaction_id AND tenant_id = p_tenant_id AND is_reversed = false;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaksi tidak ditemukan atau sudah dibalik.';
  END IF;

  -- Tandai transaksi asli sebagai reversed
  UPDATE public.transactions SET is_reversed = true, updated_at = now()
  WHERE id = p_transaction_id AND tenant_id = p_tenant_id;

  -- Buat baris pembalik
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

  -- Balik stok materials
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
