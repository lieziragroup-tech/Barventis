
-- TC-BACKUP-081. Pemeriksaan persiapan read-only.
-- Catat project ref dari dashboard terlebih dahulu. current_database() bisa sama di dua proyek.
-- Counts Storage di sini berasal dari katalog, belum membuktikan byte file tersedia.
WITH scope AS (
  SELECT '22867900-2519-429f-9567-3ea05877f916'::uuid AS tenant_id,
         '98b3bab1-6049-449e-bd78-6e6bda5bece7'::uuid AS branch_id
),
storage_inventory AS (
  SELECT b.id AS bucket_id, b.public AS is_public,
    count(o.id) AS project_objects,
    count(o.id) FILTER (WHERE split_part(o.name, '/', 1)=s.tenant_id::text) AS tenant_prefixed_objects,
    coalesce(sum(
      CASE WHEN o.metadata->>'size' ~ '^[0-9]+$' THEN (o.metadata->>'size')::numeric ELSE 0 END
    ),0) AS project_metadata_bytes,
    count(o.id) FILTER (WHERE (o.metadata->>'size' ~ '^[0-9]+$') IS NOT TRUE) AS objects_without_size
  FROM storage.buckets b CROSS JOIN scope s
  LEFT JOIN storage.objects o ON o.bucket_id=b.id
  GROUP BY b.id, b.public
)
SELECT jsonb_build_object(
  'observed_at', statement_timestamp(),
  'database_name', current_database(),
  'database_version', current_setting('server_version'),
  'tenant_present', EXISTS (SELECT 1 FROM public.tenants t WHERE t.id=s.tenant_id),
  'central_branch_present', EXISTS (SELECT 1 FROM public.branches b WHERE b.id=s.branch_id AND b.tenant_id=s.tenant_id),
  'central_materials', (SELECT count(*) FROM public.materials m WHERE m.tenant_id=s.tenant_id AND m.branch_id=s.branch_id),
  'central_location_costs', (SELECT count(*) FROM public.material_location_costs c WHERE c.tenant_id=s.tenant_id AND c.branch_id=s.branch_id),
  'extensions_to_review', coalesce((SELECT jsonb_agg(e.extname ORDER BY e.extname) FROM pg_extension e WHERE e.extname IN ('pg_cron','pg_net','postgres_fdw','http')), '[]'::jsonb),
  'storage_catalog', coalesce((SELECT jsonb_agg(to_jsonb(i) ORDER BY i.bucket_id) FROM storage_inventory i), '[]'::jsonb)
) AS restore_preflight
FROM scope s;
