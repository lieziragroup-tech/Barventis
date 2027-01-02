-- Diterapkan ke database live 2 Jan 2027 sebagai 20270102045806 guard_date_receipt_opname.
-- Penjaga server untuk tiga aturan yang sudah berlaku di aplikasi sejak rilis eaeab93 (QA B-02, B-03, B-05):
--   1) stok harian tidak boleh bertanggal setelah hari ini;
--   2) jumlah diterima antar cabang tidak boleh melebihi jumlah dikirim;
--   3) hitung stok hanya boleh disetujui bila ada bahannya dan sudah ditandatangani.
-- Hanya tulisan baru yang diperiksa; baris lama tidak diubah. Fungsi yang ada tidak diganti.
-- Rollback: supabase/rollback/20270102000001_rollback_guard_date_receipt_opname.sql

-- 1) Batas "hari ini" memakai WIT, zona waktu Indonesia yang paling awal berganti hari,
--    supaya cabang di WITA dan WIT tidak ditolak setelah tengah malam setempat.
CREATE OR REPLACE FUNCTION public.bv2_guard_daily_inventory_date()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF NEW.date > (now() AT TIME ZONE 'Asia/Jayapura')::date THEN
    RAISE EXCEPTION 'Tanggal stok harian tidak boleh melewati hari ini.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.bv2_guard_daily_inventory_date() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS bv2_guard_daily_inventory_date_trg ON public.daily_inventories;
CREATE TRIGGER bv2_guard_daily_inventory_date_trg BEFORE INSERT OR UPDATE OF date ON public.daily_inventories
  FOR EACH ROW EXECUTE FUNCTION public.bv2_guard_daily_inventory_date();

-- 2) Toleransi 0,0001 sama dengan isOverReceived di aplikasi. NaN dianggap lebih besar, jadi ikut ditolak.
CREATE OR REPLACE FUNCTION public.bv2_guard_received_qty()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF NEW.qty_received > COALESCE(NEW.qty_dispatched, 0) + 0.0001 THEN
    RAISE EXCEPTION 'Jumlah diterima tidak boleh lebih dari yang dikirim.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.bv2_guard_received_qty() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS bv2_guard_received_qty_trg ON public.inter_branch_transfer_items;
CREATE TRIGGER bv2_guard_received_qty_trg BEFORE INSERT OR UPDATE OF qty_received, qty_dispatched
  ON public.inter_branch_transfer_items
  FOR EACH ROW EXECUTE FUNCTION public.bv2_guard_received_qty();

-- 3) Diperiksa saat status BERUBAH menjadi APPROVED, termasuk bila langsung dibuat APPROVED (saat itu belum
--    ada bahannya, jadi selalu ditolak). Pemuatan data tanpa login (service role, SQL editor) tidak terpengaruh.
CREATE OR REPLACE FUNCTION public.bv2_guard_opname_approval()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $$
BEGIN
  IF auth.uid() IS NULL OR NEW.status::text IS DISTINCT FROM 'APPROVED' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status::text = 'APPROVED' THEN RETURN NEW; END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.stock_opname_items WHERE opname_id = NEW.id) THEN
    RAISE EXCEPTION 'Hitung stok belum berisi bahan, jadi belum bisa disetujui.' USING ERRCODE = 'check_violation';
  END IF;
  IF COALESCE(btrim(NEW.signature_svg), '') = '' THEN
    RAISE EXCEPTION 'Hitung stok wajib ditandatangani sebelum disetujui.' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.bv2_guard_opname_approval() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS bv2_guard_opname_approval_trg ON public.stock_opnames;
CREATE TRIGGER bv2_guard_opname_approval_trg BEFORE INSERT OR UPDATE OF status ON public.stock_opnames
  FOR EACH ROW EXECUTE FUNCTION public.bv2_guard_opname_approval();
