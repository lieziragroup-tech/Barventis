BEGIN;

INSERT INTO storage.buckets (id, name, public, allowed_mime_types)
VALUES ('tenant-backups', 'tenant-backups', false, ARRAY['application/json'])
ON CONFLICT (id) DO UPDATE SET public = false, allowed_mime_types = ARRAY['application/json'];

DROP POLICY IF EXISTS tenant_backups_storage_scope ON storage.objects;
CREATE POLICY tenant_backups_storage_scope ON storage.objects
AS RESTRICTIVE FOR ALL TO authenticated
USING (bucket_id <> 'tenant-backups' OR (
  public.internal_actor_role() = 'owner'
  AND split_part(name, '/', 1) = public.bv2_auth_tenant_id()::text
))
WITH CHECK (bucket_id <> 'tenant-backups' OR (
  public.internal_actor_role() = 'owner'
  AND split_part(name, '/', 1) = public.bv2_auth_tenant_id()::text
));

DROP POLICY IF EXISTS tenant_backups_storage_deny_anon ON storage.objects;
CREATE POLICY tenant_backups_storage_deny_anon ON storage.objects
AS RESTRICTIVE FOR ALL TO anon
USING (bucket_id <> 'tenant-backups')
WITH CHECK (bucket_id <> 'tenant-backups');

DROP POLICY IF EXISTS tenant_backups_storage_read ON storage.objects;
CREATE POLICY tenant_backups_storage_read ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'tenant-backups');

DROP POLICY IF EXISTS tenant_backups_storage_insert ON storage.objects;
CREATE POLICY tenant_backups_storage_insert ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'tenant-backups');

DROP POLICY IF EXISTS tenant_backups_storage_delete ON storage.objects;
CREATE POLICY tenant_backups_storage_delete ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'tenant-backups');

DROP POLICY IF EXISTS tenant_backups_storage_immutable ON storage.objects;
CREATE POLICY tenant_backups_storage_immutable ON storage.objects
AS RESTRICTIVE FOR UPDATE TO authenticated
USING (bucket_id <> 'tenant-backups')
WITH CHECK (bucket_id <> 'tenant-backups');

ALTER TABLE public.backups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_backups_metadata_scope ON public.backups;
CREATE POLICY tenant_backups_metadata_scope ON public.backups
AS RESTRICTIVE FOR ALL TO authenticated
USING (public.internal_actor_role() = 'owner' AND tenant_id = public.bv2_auth_tenant_id())
WITH CHECK (
  public.internal_actor_role() = 'owner' AND tenant_id = public.bv2_auth_tenant_id()
  AND split_part(storage_path, '/', 1) = tenant_id::text
);

DROP POLICY IF EXISTS tenant_backups_metadata_deny_anon ON public.backups;
CREATE POLICY tenant_backups_metadata_deny_anon ON public.backups AS RESTRICTIVE FOR ALL TO anon
USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS tenant_backups_metadata_read ON public.backups;
CREATE POLICY tenant_backups_metadata_read ON public.backups FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS tenant_backups_metadata_insert ON public.backups;
CREATE POLICY tenant_backups_metadata_insert ON public.backups FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS tenant_backups_metadata_delete ON public.backups;
CREATE POLICY tenant_backups_metadata_delete ON public.backups FOR DELETE TO authenticated USING (true);

COMMIT;
