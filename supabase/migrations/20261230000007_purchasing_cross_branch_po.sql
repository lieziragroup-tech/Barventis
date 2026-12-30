-- Purchasing memproses PO semua cabang di tenant-nya (keputusan pemilik 30 Des 2026).
-- Baca: baris PO, bahan, dan supplier semua cabang di tenant sendiri.
-- Tulis: hanya baris PO, dan hanya selama PO masih bisa diproses menurut aturan layar (resolvePoRowActions).
-- Stok, bahan, dan supplier tetap hanya bisa diubah di cabang sendiri. Akun tanpa cabang aktif tidak ikut.
-- Policy ini menambah (permissive); policy cabang yang lama tidak diubah.
-- Rollback: supabase/rollback/20261230000007_rollback_purchasing_cross_branch_po.sql
-- Diterapkan ke database live 30 Des 2026 sebagai 20261230073017 purchasing_cross_branch_po.

DROP POLICY IF EXISTS purchasing_tenant_read ON public.invoice_items;
CREATE POLICY purchasing_tenant_read ON public.invoice_items FOR SELECT TO authenticated
USING (
  tenant_id = (SELECT public.bv2_auth_tenant_id())
  AND (SELECT public.internal_actor_role()) = 'purchasing'
  AND (SELECT public.bv2_auth_branch_id()) IS NOT NULL
);

DROP POLICY IF EXISTS purchasing_tenant_read ON public.materials;
CREATE POLICY purchasing_tenant_read ON public.materials FOR SELECT TO authenticated
USING (
  tenant_id = (SELECT public.bv2_auth_tenant_id())
  AND (SELECT public.internal_actor_role()) = 'purchasing'
  AND (SELECT public.bv2_auth_branch_id()) IS NOT NULL
);

DROP POLICY IF EXISTS purchasing_tenant_read ON public.suppliers;
CREATE POLICY purchasing_tenant_read ON public.suppliers FOR SELECT TO authenticated
USING (
  tenant_id = (SELECT public.bv2_auth_tenant_id())
  AND (SELECT public.internal_actor_role()) = 'purchasing'
  AND (SELECT public.bv2_auth_branch_id()) IS NOT NULL
);

-- Aplikasi menyimpan tinjauan dengan menghapus baris PO lalu menulis ulang, jadi butuh DELETE dan INSERT
-- dengan syarat PO yang sama.
DROP POLICY IF EXISTS purchasing_po_line_delete ON public.invoice_items;
CREATE POLICY purchasing_po_line_delete ON public.invoice_items FOR DELETE TO authenticated
USING (
  tenant_id = (SELECT public.bv2_auth_tenant_id())
  AND (SELECT public.internal_actor_role()) = 'purchasing'
  AND (SELECT public.bv2_auth_branch_id()) IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM public.invoices h
    WHERE h.id = invoice_items.invoice_id
      AND h.tenant_id = invoice_items.tenant_id
      AND h.branch_id = invoice_items.branch_id
      AND upper(COALESCE(h.status::text, '')) NOT IN ('RECEIVED', 'CANCELLED', 'CANCELED')
      AND upper(COALESCE(NULLIF(h.workflow_status::text, ''), NULLIF(h.approval_status::text, ''), h.status::text, 'REQUESTED'))
          IN ('REQUESTED', 'DRAFT', 'ON_REVIEW', 'VALIDATION_SUPPLIER', 'PENDING_HEADBAR')
  )
);

DROP POLICY IF EXISTS purchasing_po_line_insert ON public.invoice_items;
CREATE POLICY purchasing_po_line_insert ON public.invoice_items FOR INSERT TO authenticated
WITH CHECK (
  tenant_id = (SELECT public.bv2_auth_tenant_id())
  AND (SELECT public.internal_actor_role()) = 'purchasing'
  AND (SELECT public.bv2_auth_branch_id()) IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM public.invoices h
    WHERE h.id = invoice_items.invoice_id
      AND h.tenant_id = invoice_items.tenant_id
      AND h.branch_id = invoice_items.branch_id
      AND upper(COALESCE(h.status::text, '')) NOT IN ('RECEIVED', 'CANCELLED', 'CANCELED')
      AND upper(COALESCE(NULLIF(h.workflow_status::text, ''), NULLIF(h.approval_status::text, ''), h.status::text, 'REQUESTED'))
          IN ('REQUESTED', 'DRAFT', 'ON_REVIEW', 'VALIDATION_SUPPLIER', 'PENDING_HEADBAR')
  )
  AND EXISTS (
    SELECT 1 FROM public.materials m
    WHERE m.id = invoice_items.material_id
      AND m.tenant_id = invoice_items.tenant_id
      AND m.branch_id = invoice_items.branch_id
  )
);
