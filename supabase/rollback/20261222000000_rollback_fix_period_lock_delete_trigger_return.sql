-- Rollback F-14: mengembalikan kedua fungsi ke definisi sebelum 22 Des 2026 (RETURN NEW pada semua operasi).
-- PERINGATAN: setelah rollback, DELETE pada transactions dan stock_opnames kembali dibatalkan diam-diam.
-- Jalankan hanya bila perbaikan terbukti menimbulkan masalah lain, dan catat sebagai risiko terbuka.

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

    RETURN NEW;
END;
$function$;

COMMIT;
