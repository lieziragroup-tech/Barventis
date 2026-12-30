-- Mengembalikan keadaan sebelum 20261230000005: kedua fungsi bisa dipanggil pengguna login lagi.
DO $$
DECLARE sig text;
BEGIN
  FOREACH sig IN ARRAY ARRAY[
    'public.atomic_split_material_zero_waste_v18(uuid,uuid,bigint,numeric,jsonb,text,text)',
    'public.atomic_deduct_fefo(uuid,bigint,numeric,text)'
  ] LOOP
    IF to_regprocedure(sig) IS NOT NULL THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', sig);
    END IF;
  END LOOP;
END $$;
