-- Mencabut akses Purchasing lintas cabang dari migrasi 20261230000007. Policy cabang yang lama tidak tersentuh.
DROP POLICY IF EXISTS purchasing_tenant_read ON public.invoice_items;
DROP POLICY IF EXISTS purchasing_tenant_read ON public.materials;
DROP POLICY IF EXISTS purchasing_tenant_read ON public.suppliers;
DROP POLICY IF EXISTS purchasing_po_line_delete ON public.invoice_items;
DROP POLICY IF EXISTS purchasing_po_line_insert ON public.invoice_items;
