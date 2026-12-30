-- Mengembalikan keadaan sebelum 20261230000004: fungsi POS lama bisa dipanggil pengguna login lagi.
DO $$
DECLARE sig text;
BEGIN
  FOREACH sig IN ARRAY ARRAY[
    'public.bulk_pos_sync(uuid,uuid,jsonb,jsonb,date,date)',
    'public.sync_pos_batch_atomic(uuid,uuid,jsonb,jsonb,jsonb)',
    'public.process_pos_sync_atomic(uuid,jsonb,uuid,character varying)',
    'public.batch_deduct_stock_atomic(jsonb)'
  ] LOOP
    IF to_regprocedure(sig) IS NOT NULL THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', sig);
    END IF;
  END LOOP;
END $$;

ALTER TABLE public.materials DROP CONSTRAINT IF EXISTS materials_stock_not_nan;
