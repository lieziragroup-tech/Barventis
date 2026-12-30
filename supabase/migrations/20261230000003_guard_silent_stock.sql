-- D5 tahap 2: tutup jalur ubah stok tanpa jejak bagi pengguna selain Owner dan Super Admin.
-- Fungsi server resmi (SECURITY DEFINER) dan server tanpa login tidak terpengaruh.
-- Rilis kode aplikasi pasangannya LEBIH DULU: versi lama menulis stok awal dan impor secara langsung.
-- Rollback: supabase/rollback/20261230000003_rollback_guard_silent_stock.sql
--
-- Diterapkan ke database live 30 Des 2026 sebagai 20261230055539 guard_silent_stock.

-- 1) Tulisan langsung: stok tidak boleh naik, kartu stok tidak boleh diubah atau dihapus.
-- Sengaja SECURITY INVOKER: current_user = 'authenticated' hanya untuk tulisan langsung dari aplikasi atau API
-- (dan fungsi tanpa SECURITY DEFINER). Di dalam fungsi server, current_user adalah pemilik fungsi.
CREATE OR REPLACE FUNCTION public.bv2_guard_silent_stock()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated')
     AND NOT public.bv2_is_admin() AND NOT public.bv2_is_superadmin() THEN
    IF TG_TABLE_NAME = 'transactions' THEN
      RAISE EXCEPTION 'AUTH: Kartu stok tidak boleh diubah atau dihapus langsung. Gunakan pembatalan di modul sumbernya.'
        USING ERRCODE = '42501';
    END IF;
    IF TG_OP = 'INSERT' THEN
      IF COALESCE(NEW.qty_resto, 0) > 0 OR COALESCE(NEW.qty_central, 0) > 0 THEN
        RAISE EXCEPTION 'AUTH: Stok awal harus dicatat lewat mutasi masuk.' USING ERRCODE = '42501';
      END IF;
    ELSIF COALESCE(NEW.qty_resto, 0) > COALESCE(OLD.qty_resto, 0)
       OR COALESCE(NEW.qty_central, 0) > COALESCE(OLD.qty_central, 0) THEN
      RAISE EXCEPTION 'AUTH: Stok tidak boleh ditambah langsung. Gunakan mutasi masuk, penerimaan barang, atau transfer.'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.bv2_guard_silent_stock() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS bv2_guard_silent_stock_trg ON public.materials;
CREATE TRIGGER bv2_guard_silent_stock_trg BEFORE INSERT OR UPDATE OF qty_resto, qty_central ON public.materials
  FOR EACH ROW EXECUTE FUNCTION public.bv2_guard_silent_stock();

DROP TRIGGER IF EXISTS bv2_guard_silent_stock_trg ON public.transactions;
CREATE TRIGGER bv2_guard_silent_stock_trg BEFORE UPDATE OR DELETE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.bv2_guard_silent_stock();

-- 2) deduct_stock_atomic: angka negatif menambah stok tanpa kartu. Hanya Owner dan Super Admin.
CREATE OR REPLACE FUNCTION public.deduct_stock_atomic(p_material_id bigint, p_deduct_qty numeric)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_mat record;
BEGIN
  IF p_deduct_qty IS NULL OR p_deduct_qty = 'NaN'::numeric THEN
    RAISE EXCEPTION 'Jumlah potong stok tidak valid.' USING ERRCODE = 'check_violation';
  END IF;
  IF p_deduct_qty < 0 AND auth.uid() IS NOT NULL
     AND NOT public.bv2_is_admin() AND NOT public.bv2_is_superadmin() THEN
    RAISE EXCEPTION 'AUTH: Penambahan stok harus lewat mutasi masuk, penerimaan barang, atau transfer.'
      USING ERRCODE = '42501';
  END IF;

  SELECT id, branch_id INTO v_mat FROM public.materials WHERE id = p_material_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Material tidak ditemukan.';
  END IF;

  PERFORM public.bv2_assert_branch_access(v_mat.branch_id);

  UPDATE public.materials
  SET qty_resto = qty_resto - p_deduct_qty,
      updated_at = now()
  WHERE id = p_material_id;
END $$;

-- 3) Pecah bahan: jumlah sumber negatif menaikkan stok sumber. Baris lama tidak diperiksa ulang.
ALTER TABLE public.zero_waste_splits DROP CONSTRAINT IF EXISTS zero_waste_splits_source_qty_positive;
ALTER TABLE public.zero_waste_splits ADD CONSTRAINT zero_waste_splits_source_qty_positive
  CHECK (source_qty > 0 AND source_qty <> 'NaN'::numeric) NOT VALID;

-- 4) bv_upsert_material_v13 membuat bahan berstok tanpa kartu dan tidak dipanggil aplikasi.
REVOKE ALL ON FUNCTION public.bv_upsert_material_v13(uuid, uuid, character varying, character varying, character varying, bigint, character varying, character varying, bigint, numeric, numeric, numeric, numeric, numeric, boolean, boolean, boolean, boolean, character varying, character varying) FROM PUBLIC, anon, authenticated;
