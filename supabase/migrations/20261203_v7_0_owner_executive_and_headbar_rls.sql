-- ============================================================================
-- Barventis v7.0 — Owner Executive Read-Only & Head Bar Operational Authority
-- Tanggal: 3 Desember 2026
-- Target: Supabase PostgreSQL (Idempotent)
-- ============================================================================

-- 1. Tambah kolom jejak konfirmasi singkat Owner pada berita_acara_documents
ALTER TABLE public.berita_acara_documents
  ADD COLUMN IF NOT EXISTS owner_note text NULL,
  ADD COLUMN IF NOT EXISTS owner_decided_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS owner_decided_by uuid NULL;

-- 2. Berikan izin UPDATE pengaturan outlet (`tenants`) kepada Head Bar (tangan kanan Owner)
DROP POLICY IF EXISTS "bv60_tenants_owner_update" ON public.tenants;
CREATE POLICY "bv60_tenants_owner_update"
ON public.tenants
FOR UPDATE
TO authenticated
USING (
  id = public.bv2_auth_tenant_id()
  AND LOWER(COALESCE(public.bv2_auth_role(), '')) IN (
    'owner', 'admin / owner', 'admin  owner', 'admin',
    'head bar', 'supervisor', 'super admin', 'superadmin'
  )
)
WITH CHECK (
  id = public.bv2_auth_tenant_id()
  AND LOWER(COALESCE(public.bv2_auth_role(), '')) IN (
    'owner', 'admin / owner', 'admin  owner', 'admin',
    'head bar', 'supervisor', 'super admin', 'superadmin'
  )
);

-- 3. Izinkan Head Bar mengelola undangan staf pada tenant aktif
DROP POLICY IF EXISTS "invitations_select_scoped" ON public.invitations;
CREATE POLICY "invitations_select_scoped"
ON public.invitations
FOR SELECT
TO authenticated
USING (
  public.bv2_is_superadmin()
  OR (
    tenant_id = public.bv2_auth_tenant_id()
    AND LOWER(COALESCE(public.bv2_auth_role(), '')) IN (
      'owner', 'admin / owner', 'admin  owner', 'head bar', 'supervisor'
    )
  )
);

DROP POLICY IF EXISTS "invitations_delete_scoped" ON public.invitations;
CREATE POLICY "invitations_delete_scoped"
ON public.invitations
FOR DELETE
TO authenticated
USING (
  public.bv2_is_superadmin()
  OR (
    tenant_id = public.bv2_auth_tenant_id()
    AND LOWER(COALESCE(public.bv2_auth_role(), '')) IN (
      'owner', 'admin / owner', 'admin  owner', 'head bar', 'supervisor'
    )
  )
);
