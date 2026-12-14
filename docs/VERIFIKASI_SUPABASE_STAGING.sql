-- Jalankan Query 1 di SQL Editor project staging Barventis.
-- Query ini hanya membaca katalog. QA-PO-01 tidak membuat migrasi baru.
WITH expected(signature) AS (
  VALUES
    ('public.list_central_purchase_orders_v16()'),
    ('public.check_central_purchase_order_v16(bigint,text,text,text,jsonb,text)'),
    ('public.create_purchase_order_v17(uuid,public.stock_location,text,text,text,jsonb)'),
    ('public.check_central_purchase_order_v17(bigint,text,text,text,text,text,jsonb,text)'),
    ('public.receive_purchase_order_v15(bigint,uuid,date,jsonb,jsonb)'),
    ('public.finish_purchase_order_v15(bigint)'),
    ('public.can_access_po_receipt_v17(text,boolean)')
), resolved AS (
  SELECT signature, to_regprocedure(signature) AS function_oid
  FROM expected
), receipt_objects AS (
  SELECT
    to_regclass('public.po_daily_counters_v17') IS NOT NULL AS po_counter_installed,
    to_regclass('supabase_migrations.schema_migrations') IS NOT NULL AS migration_history_exists,
    EXISTS (
      SELECT FROM pg_catalog.pg_trigger
      WHERE tgrelid = to_regclass('public.invoices')
        AND tgname = 'validate_po_receipt_ref_v17' AND tgenabled IN ('O', 'A')
    ) AS po_receipt_trigger_enabled,
    (SELECT count(*) FROM pg_catalog.pg_policies
     WHERE schemaname = 'storage' AND tablename = 'objects'
       AND policyname IN ('po_receipts_scope_v17', 'po_receipts_no_update_v17',
                          'po_receipts_no_delete_v17', 'po_receipts_no_anon_v17',
                          'po_receipts_insert_v17', 'po_receipts_read_v17')) AS po_receipt_policy_count
)
SELECT jsonb_build_object(
  'objects', (SELECT to_jsonb(receipt_objects) FROM receipt_objects),
  'rpc', (SELECT jsonb_agg(jsonb_build_object(
    'signature', signature,
    'installed', function_oid IS NOT NULL,
    'authenticated_execute', has_function_privilege('authenticated', function_oid, 'EXECUTE'),
    'anon_execute', has_function_privilege('anon', function_oid, 'EXECUTE')
  ) ORDER BY signature) FROM resolved)
) AS barventis_staging_po_check;

-- Query 2. Jalankan terpisah hanya jika migration_history_exists = true.
-- Migrasi yang diterapkan manual lewat SQL Editor bisa tidak tercatat di histori.
-- SELECT version
-- FROM supabase_migrations.schema_migrations
-- WHERE version IN ('20261211000000', '20261211000001', '20261213000000', '20261213000001')
-- ORDER BY version;
