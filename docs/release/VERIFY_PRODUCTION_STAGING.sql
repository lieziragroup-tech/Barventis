-- Read-only. Execute after 20261214011020 and before browser retests.
WITH signatures(signature) AS (
  VALUES ('public.record_olah_bahan_atomic_v18(uuid,uuid,text,text,jsonb)'),
         ('public.get_production_residues_v18(uuid,uuid,date,date)')
), functions AS (
  SELECT signature, to_regprocedure(signature) AS oid FROM signatures
)
SELECT signature AS pemeriksaan,
       oid IS NOT NULL
       AND coalesce(has_function_privilege('authenticated', oid, 'EXECUTE'), false)
       AND NOT coalesce(has_function_privilege('anon', oid, 'EXECUTE'), true) AS lulus
FROM functions
UNION ALL
SELECT 'snapshot item produksi', EXISTS (
  SELECT 1 FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'production_trimming_batches'
    AND column_name = 'prep_data' AND data_type = 'jsonb'
)
UNION ALL
SELECT 'trigger lot produksi lama kompatibel', coalesce(
  strpos(pg_get_functiondef(to_regprocedure('public.materialize_production_output_lot_v4()')),
    'Atomic prep writes its own verified lot.') > 0, true
)
UNION ALL
SELECT 'status lot produksi kompatibel', coalesce(
  strpos(pg_get_functiondef(to_regprocedure('public.record_olah_bahan_atomic_v18(uuid,uuid,text,text,jsonb)')),
    $$END, 'active', true, 'production', v_batch.id::text,$$) > 0, false
)
ORDER BY pemeriksaan;
