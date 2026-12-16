-- Read-only checks after 20261214010900 and 20261214010910.
WITH rpc_targets(signature) AS (
  VALUES ('public.atomic_record_waste_v19(uuid,bigint,numeric,text,text,date,text,uuid,text)'),
         ('public.atomic_cancel_waste_v19(uuid,uuid,bigint,text)')
), identified AS (
  SELECT signature, to_regprocedure(signature) AS oid
  FROM rpc_targets
)
SELECT signature AS pemeriksaan,
       oid IS NOT NULL
       AND coalesce(has_function_privilege('authenticated', oid, 'EXECUTE'), false)
       AND NOT coalesce(has_function_privilege('anon', oid, 'EXECUTE'), true) AS lulus
FROM identified
UNION ALL
SELECT 'jejak transaksi pada mutasi lot', EXISTS (
  SELECT 1 FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'material_lot_movements_v4'
    AND column_name = 'source_transaction_id' AND data_type = 'bigint'
)
UNION ALL
SELECT 'mutasi lot dapat memakai rujukan ledger langsung', EXISTS (
  SELECT 1 FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'material_lot_movements_v4'
    AND column_name = 'daily_inventory_item_id' AND is_nullable = 'YES'
) AND EXISTS (
  SELECT 1 FROM pg_constraint
  WHERE conrelid = 'public.material_lot_movements_v4'::regclass
    AND conname = 'material_lot_movements_v4_posting_reference' AND convalidated
)
UNION ALL
SELECT 'waktu pembatalan pada catatan waste', EXISTS (
  SELECT 1 FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'waste_logs'
    AND column_name = 'reversed_at' AND data_type = 'timestamp with time zone'
)
ORDER BY pemeriksaan;
