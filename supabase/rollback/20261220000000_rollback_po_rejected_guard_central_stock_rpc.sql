-- Rollback untuk 20261220000000_fix_po_rejected_guard_central_stock_rpc.sql
-- Menghapus trigger penjaga PO ditolak dan RPC stok Central, lalu mengembalikan hak EXECUTE
-- lama pada receive_invoice_atomic (PUBLIC/anon/authenticated). Tidak menyentuh data.

BEGIN;

DROP TRIGGER IF EXISTS guard_rejected_po_not_received_v20 ON public.invoices;
DROP FUNCTION IF EXISTS public.guard_rejected_po_not_received_v20();

DROP FUNCTION IF EXISTS public.list_central_material_stock_v20();

GRANT EXECUTE ON FUNCTION public.receive_invoice_atomic(bigint, uuid, uuid) TO PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.receive_invoice_atomic(uuid, uuid, uuid) TO PUBLIC, anon, authenticated;

COMMIT;
