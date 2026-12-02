-- Barventis v6.0 — Allow Tenant Owner / Admin to UPDATE their own tenant profile & overhead_pct
-- Fixes PostgREST PGRST116 (0 rows updated) when Owner updates Profil Resto / overhead_pct.
ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "bv60_tenants_owner_update" ON public.tenants;
CREATE POLICY "bv60_tenants_owner_update"
ON public.tenants
FOR UPDATE
TO authenticated
USING (
  id = public.bv2_auth_tenant_id()
  AND LOWER(COALESCE(public.bv2_auth_role(), '')) IN ('owner', 'admin / owner', 'admin  owner', 'admin', 'super admin', 'superadmin')
)
WITH CHECK (
  id = public.bv2_auth_tenant_id()
  AND LOWER(COALESCE(public.bv2_auth_role(), '')) IN ('owner', 'admin / owner', 'admin  owner', 'admin', 'super admin', 'superadmin')
);
