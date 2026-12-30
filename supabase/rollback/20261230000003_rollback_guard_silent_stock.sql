-- Membatalkan 20261230000003. deduct_stock_atomic kembali ke isi live sebelum migrasi.
DROP TRIGGER IF EXISTS bv2_guard_silent_stock_trg ON public.materials;
DROP TRIGGER IF EXISTS bv2_guard_silent_stock_trg ON public.transactions;
DROP FUNCTION IF EXISTS public.bv2_guard_silent_stock();

CREATE OR REPLACE FUNCTION public.deduct_stock_atomic(p_material_id bigint, p_deduct_qty numeric)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
DECLARE
  v_mat record;
BEGIN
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

ALTER TABLE public.zero_waste_splits DROP CONSTRAINT IF EXISTS zero_waste_splits_source_qty_positive;
GRANT EXECUTE ON FUNCTION public.bv_upsert_material_v13(uuid, uuid, character varying, character varying, character varying, bigint, character varying, character varying, bigint, numeric, numeric, numeric, numeric, numeric, boolean, boolean, boolean, boolean, character varying, character varying) TO authenticated;
