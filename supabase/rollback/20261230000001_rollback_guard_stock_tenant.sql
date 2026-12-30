-- Melepas penjaga perusahaan pada stok (20261230000001). Ini membuka lagi celah D3.

BEGIN;

DROP TRIGGER IF EXISTS bv2_guard_stock_tenant_trg ON public.materials;
DROP TRIGGER IF EXISTS bv2_guard_stock_tenant_trg ON public.material_batches;
DROP FUNCTION IF EXISTS public.bv2_guard_stock_tenant();

COMMIT;
