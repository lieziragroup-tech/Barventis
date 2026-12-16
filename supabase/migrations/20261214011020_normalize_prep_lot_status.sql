BEGIN;

-- Use the same lot status value as the hosted material_batches check and EOD receipts.
DO $migration$
DECLARE
  v_definition text := pg_get_functiondef('public.record_olah_bahan_atomic_v18(uuid,uuid,text,text,jsonb)'::regprocedure);
  v_legacy text := $value$END, 'ACTIVE', true, 'production', v_batch.id::text,$value$;
  v_normalized text := $value$END, 'active', true, 'production', v_batch.id::text,$value$;
BEGIN
  IF strpos(v_definition, v_normalized) > 0 THEN RETURN; END IF;
  IF strpos(v_definition, v_legacy) = 0 THEN
    RAISE EXCEPTION 'Definisi lot Olah Bahan perlu diperiksa sebelum migrasi.';
  END IF;
  EXECUTE replace(v_definition, v_legacy, v_normalized);
END
$migration$;

NOTIFY pgrst, 'reload schema';
COMMIT;
