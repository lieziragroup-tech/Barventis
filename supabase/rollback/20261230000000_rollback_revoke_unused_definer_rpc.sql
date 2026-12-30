-- Membuka kembali hak panggil persis seperti sebelum 20261230000000. Ini membuka lagi celah D2 dan D4.

BEGIN;

GRANT EXECUTE ON FUNCTION public.approve_stock_opname(bigint, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.atomic_record_olah_bahan(uuid, uuid, text, bigint, numeric, text, bigint, numeric, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.atomic_record_purchase(uuid, bigint, bigint, numeric, character varying, numeric, date, text, uuid, text, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.register_new_tenant_with_profile(text, text, text) TO anon, authenticated;

COMMIT;
