BEGIN;

ALTER TABLE public.waste_logs
  DROP CONSTRAINT IF EXISTS waste_logs_source_type_check,
  ADD CONSTRAINT waste_logs_source_type_check
  CHECK (source_type IN (
    'TRIMMING', 'MANUAL_BAR', 'EXPIRED', 'SPOILAGE', 'WASTE', 'BREAKAGE', 'COMP'
  ));

COMMIT;
