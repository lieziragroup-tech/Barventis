-- Mengganti baris PO dalam satu transaksi (D25). Sebelumnya aplikasi menghapus lalu menulis ulang lewat dua
-- permintaan terpisah, sehingga kegagalan di langkah kedua (mis. jumlah 0) menghilangkan semua baris PO.
-- SECURITY INVOKER: policy RLS invoices dan invoice_items tetap berlaku untuk pemanggil.
-- Harus diterapkan SEBELUM aplikasi yang memanggilnya dirilis.
-- Rollback: supabase/rollback/20261230000008_rollback_replace_po_items_atomic.sql
-- Diterapkan ke database live 30 Des 2026 sebagai 20261230075438 replace_po_items_atomic.

CREATE OR REPLACE FUNCTION public.replace_po_items_v1(p_invoice_id bigint, p_items jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $function$
DECLARE
  v_invoice public.invoices%ROWTYPE;
BEGIN
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR p_items = '[]'::jsonb THEN
    RAISE EXCEPTION 'Daftar barang PO kosong.';
  END IF;
  SELECT * INTO v_invoice FROM public.invoices WHERE id = p_invoice_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PO tidak ditemukan.' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.invoice_items WHERE invoice_id = p_invoice_id AND tenant_id = v_invoice.tenant_id;
  INSERT INTO public.invoice_items (invoice_id, tenant_id, branch_id, material_id, qty, unit_price)
  SELECT p_invoice_id, v_invoice.tenant_id, v_invoice.branch_id, i.material_id, i.qty, i.unit_price
  FROM jsonb_to_recordset(p_items) AS i(material_id bigint, qty numeric, unit_price numeric);
END
$function$;

REVOKE ALL ON FUNCTION public.replace_po_items_v1(bigint, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.replace_po_items_v1(bigint, jsonb) TO authenticated;
