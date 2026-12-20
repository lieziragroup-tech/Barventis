-- 20 Des 2026 - Keputusan Owner atas O-a dan O-b (retest P0 lintas role).
--
-- O-b  Untuk PO, workflow_status = CLOSED_REJECTED adalah satu-satunya acuan "ditolak".
--      Kolom status PO yang ditolak tetap SENT, sehingga dua RPC terima lama
--      (receive_invoice_atomic, atomic_receive_invoice_wac_v3) yang hanya menolak
--      RECEIVED/CANCELLED masih bisa menerima PO yang sudah ditolak dan menambah stok.
--      Satu trigger di tabel invoices menutup semua jalur sekaligus.
--      Kedua RPC lama itu tidak dipakai klien; hak EXECUTE anon dicabut.
-- O-a  Purchasing tidak boleh membaca materials cabang Central (RLS per cabang), sehingga
--      panel "Proses PO" untuk PO CENTRAL menampilkan stok BSD. RPC baru mengembalikan stok
--      gudang Central hanya untuk role purchasing, central, owner.
--
-- Tidak mengubah data. Rollback: supabase/rollback/20261220000000_rollback_po_rejected_guard_central_stock_rpc.sql

BEGIN;

CREATE OR REPLACE FUNCTION public.guard_rejected_po_not_received_v20()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
  IF NEW.status::text = 'RECEIVED'
     AND OLD.status::text IS DISTINCT FROM 'RECEIVED'
     AND upper(COALESCE(OLD.workflow_status::text, OLD.approval_status::text, '')) IN ('REJECTED', 'CLOSED_REJECTED') THEN
    RAISE EXCEPTION 'PO yang ditolak tidak dapat diterima.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$function$;

DROP TRIGGER IF EXISTS guard_rejected_po_not_received_v20 ON public.invoices;
CREATE TRIGGER guard_rejected_po_not_received_v20
  BEFORE UPDATE OF status ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.guard_rejected_po_not_received_v20();

REVOKE EXECUTE ON FUNCTION public.receive_invoice_atomic(bigint, uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.receive_invoice_atomic(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.receive_invoice_atomic(bigint, uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.receive_invoice_atomic(uuid, uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_central_material_stock_v20()
RETURNS TABLE (
  id bigint,
  name text,
  unit text,
  supplier text,
  qty_central numeric,
  min_stock numeric,
  price numeric,
  new_price numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT m.id, m.name::text, m.unit::text, m.supplier::text,
         m.qty_central, m.min_stock, m.price::numeric, m.new_price
  FROM public.materials m
  WHERE m.tenant_id = public.bv2_auth_tenant_id()
    AND m.branch_id = public.active_central_warehouse_v16(public.bv2_auth_tenant_id())
    AND m.is_active IS NOT FALSE
    AND public.internal_actor_role() IN ('purchasing', 'central', 'owner')
$function$;

REVOKE ALL ON FUNCTION public.list_central_material_stock_v20() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_central_material_stock_v20() TO authenticated;

COMMIT;
