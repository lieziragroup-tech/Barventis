-- 22 Des 2026 - F-14: trigger kunci periode membatalkan diam-diam setiap DELETE.
--
-- Temuan (uji impor ESB "Timpa Baru" pada data live, lalu dibuktikan dengan DELETE dalam
-- transaksi yang dibatalkan):
--   check_transaction_period_lock (trigger BEFORE INSERT OR UPDATE OR DELETE pada transactions)
--   dan check_opname_period_lock (trigger yang sama pada stock_opnames) selalu diakhiri
--   "RETURN NEW". Pada DELETE, NEW bernilai NULL. Trigger BEFORE ROW yang mengembalikan NULL
--   membatalkan operasi untuk baris itu tanpa error. Akibatnya setiap DELETE pada kedua tabel
--   tidak menghapus apa pun dan tidak melaporkan kegagalan:
--     - commit_esb_sales_import_v1 mode timpa tidak menghapus POS_SALE lama, penjualan tanggal
--       yang tumpang tindih terhitung ganda di Cost Control;
--     - hapus stock opname dari klien dan reset legacy tidak berefek;
--     - RPC yang menghapus transaksi (hapus cabang, reset tenant) tidak benar-benar menghapus.
--
-- Perbaikan: pada DELETE kembalikan OLD. Badan fungsi, atribut (SECURITY DEFINER, search_path)
-- dan pesan penolakan periode terkunci tidak berubah. Trigger INSERT/UPDATE tetap memakai NEW.
--
-- Tidak mengubah data. Rollback: supabase/rollback/20261222000000_rollback_fix_period_lock_delete_trigger_return.sql

BEGIN;

CREATE OR REPLACE FUNCTION public.check_transaction_period_lock()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_date DATE;
    v_tenant_id UUID;
BEGIN
    IF TG_OP = 'DELETE' THEN
        v_date := OLD.date;
        v_tenant_id := OLD.tenant_id;
    ELSE
        v_date := NEW.date;
        v_tenant_id := NEW.tenant_id;
    END IF;

    IF public.is_period_locked(v_tenant_id, EXTRACT(YEAR FROM v_date)::INT, EXTRACT(MONTH FROM v_date)::INT) THEN
        RAISE EXCEPTION 'Akses ditolak: Periode transaksi %/% telah dikunci oleh Owner / Super Admin.',
                        EXTRACT(MONTH FROM v_date)::INT, EXTRACT(YEAR FROM v_date)::INT;
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.check_opname_period_lock()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_month INT;
    v_year INT;
    v_tenant_id UUID;
BEGIN
    IF TG_OP = 'DELETE' THEN
        v_month := OLD.period_month;
        v_year := OLD.period_year;
        v_tenant_id := OLD.tenant_id;
    ELSE
        v_month := NEW.period_month;
        v_year := NEW.period_year;
        v_tenant_id := NEW.tenant_id;
    END IF;

    IF public.is_period_locked(v_tenant_id, v_year, v_month) THEN
        RAISE EXCEPTION 'Akses ditolak: Periode stock opname %/% telah dikunci.', v_month, v_year;
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$function$;

COMMIT;
