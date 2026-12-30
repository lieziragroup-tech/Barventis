-- D5 tahap 1: kartu stok meninggalkan jejak. Tidak memblokir apa pun.
-- 1) Setiap UPDATE dan DELETE pada transactions dicatat di audit_logs (nilai lama dan baru), memakai
--    fn_audit_trigger yang sudah dipakai tabel materials. Staf tidak bisa mengubah atau menghapus audit_logs.
-- 2) Kartu baru tanpa created_by diisi pengguna yang login (adjust_material_stock, misalnya, tidak mengisinya).
-- Rollback: supabase/rollback/20261230000002_rollback_audit_stock_cards.sql
--
-- Diterapkan ke database live 30 Des 2026 sebagai 20261230055515 audit_stock_cards.

CREATE OR REPLACE FUNCTION public.bv2_fill_card_actor()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF NEW.created_by IS NULL THEN
    -- Hanya pengguna yang punya profil, agar foreign key tidak gagal.
    NEW.created_by := (SELECT u.id FROM public.users u WHERE u.id = auth.uid());
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.bv2_fill_card_actor() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS bv2_fill_card_actor_trg ON public.transactions;
CREATE TRIGGER bv2_fill_card_actor_trg BEFORE INSERT ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.bv2_fill_card_actor();

DROP TRIGGER IF EXISTS trg_audit_transactions ON public.transactions;
CREATE TRIGGER trg_audit_transactions AFTER UPDATE OR DELETE ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.fn_audit_trigger();
