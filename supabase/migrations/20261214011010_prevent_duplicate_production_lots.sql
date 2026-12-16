BEGIN;

-- Hosted databases can still have the legacy production lot trigger.
-- Keep its behavior for legacy batches and defer canonical lots to the atomic RPC.
DO $migration$
DECLARE
  v_function oid := to_regprocedure('public.materialize_production_output_lot_v4()');
  v_definition text;
  v_original_body text;
  v_guarded_body text;
BEGIN
  IF v_function IS NULL THEN RETURN; END IF;

  SELECT p.prosrc, pg_get_functiondef(p.oid)
  INTO STRICT v_original_body, v_definition
  FROM pg_proc p
  JOIN pg_language l ON l.oid = p.prolang
  WHERE p.oid = v_function AND l.lanname = 'plpgsql' AND p.prorettype = 'pg_catalog.trigger'::regtype;

  IF strpos(v_original_body, 'Atomic prep writes its own verified lot.') > 0 THEN RETURN; END IF;
  v_guarded_body := regexp_replace(v_original_body, E'\\mBEGIN\\M', $guard$BEGIN
  -- Atomic prep writes its own verified lot.
  IF NEW.type = 'IN' AND NEW.source_module = 'production' AND EXISTS (
    SELECT 1
    FROM public.production_trimming_batches b
    WHERE b.tenant_id = NEW.tenant_id AND b.branch_id = NEW.branch_id
      AND b.id::text = NEW.source_record_id AND b.prep_request_key IS NOT NULL
      AND NEW.idempotency_key = 'prep:' || b.id::text || ':target:' || NEW.material_id::text
  ) THEN
    RETURN NEW;
  END IF;
$guard$, 'i');

  IF v_guarded_body = v_original_body OR strpos(v_definition, v_original_body) = 0 THEN
    RAISE EXCEPTION 'Definisi trigger lot produksi perlu diperiksa sebelum migrasi.';
  END IF;
  EXECUTE replace(v_definition, v_original_body, v_guarded_body);
END
$migration$;

COMMIT;
