-- Jalankan di SQL Editor Barventis staging dan kemudian pada target produksi terpisah.
-- Query hanya membaca metadata. Cocokkan project ref pada Supabase Dashboard.
WITH expected(signature) AS (
  VALUES
    ('public.save_daily_inventory_atomic_v14(uuid,uuid,date,text,jsonb,boolean)'),
    ('public.cancel_branch_request_v15(bigint,text)'),
    ('public.dispatch_branch_shipment_v15(uuid,uuid,jsonb,text,bigint)'),
    ('public.list_pending_branch_requests_v15()'),
    ('public.receive_branch_shipment_v15(uuid,jsonb,text)'),
    ('public.create_purchase_order_v17(uuid,public.stock_location,text,text,text,jsonb)'),
    ('public.check_central_purchase_order_v17(bigint,text,text,text,text,text,jsonb,text)'),
    ('public.delete_branch_cascade_v16(uuid,uuid)'),
    ('public.approve_tenant_reset(uuid,boolean,text)')
), resolved AS (
  SELECT signature, to_regprocedure(signature) AS oid FROM expected
)
SELECT jsonb_build_object(
  'rpcs', (
    SELECT jsonb_agg(jsonb_build_object(
      'signature', signature, 'installed', oid IS NOT NULL,
      'authenticated_execute', coalesce(has_function_privilege('authenticated', oid, 'EXECUTE'),false),
      'anon_execute', coalesce(has_function_privilege('anon', oid, 'EXECUTE'),false)
    ) ORDER BY signature) FROM resolved
  ),
  'waste_constraint_present', EXISTS (
    SELECT FROM pg_constraint WHERE conrelid = to_regclass('public.waste_logs') AND conname = 'waste_logs_source_type_check'
  ),
  'tenant_backup_bucket_private', EXISTS (SELECT FROM storage.buckets WHERE id = 'tenant-backups' AND NOT public),
  'tenant_backup_restrictions_present', (
    SELECT count(*) FROM pg_policies WHERE policyname IN (
      'tenant_backups_storage_scope', 'tenant_backups_storage_deny_anon',
      'tenant_backups_storage_immutable', 'tenant_backups_metadata_scope', 'tenant_backups_metadata_deny_anon'
    )
  ),
  'migration_history_present', to_regclass('supabase_migrations.schema_migrations') IS NOT NULL,
  'trial_rpcs_available_to_app_roles', coalesce((
    SELECT jsonb_agg(p.oid::regprocedure::text ORDER BY p.proname)
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prokind = 'f'
      AND (p.proname LIKE '%beta_testing%' OR p.proname LIKE '%trial_demo%')
      AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))
  ), '[]'::jsonb)
) AS verification;
