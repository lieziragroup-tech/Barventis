-- Rollback PL-12 opsi D (20261227000110_plan_setting_changes.sql).
-- 1. Mengembalikan set_plan_setting_v1 ke versi TP-2 (20261227000100): tanpa penulisan jejak, hak akses tidak berubah.
-- 2. Tabel plan_setting_changes TIDAK pernah dihapus bila sudah berisi riwayat: rollback ini tidak boleh menghilangkan jejak.
--    Bila kosong, tabel dan pelindungnya dihapus. Bila berisi, tabel dan pelindung dibiarkan (rollback aman dijalankan ulang,
--    dan migrasi 20261227000110 dapat dipasang lagi tanpa kehilangan riwayat).
-- Tidak menyentuh plan_settings maupun audit_logs.

CREATE OR REPLACE FUNCTION public.set_plan_setting_v1(p_key text, p_value jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_old jsonb;
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'AUTH: Hanya Super Admin yang dapat mengelola langganan.' USING ERRCODE = '42501';
  END IF;
  IF p_key IS DISTINCT FROM 'enforcement_enabled' THEN
    RAISE EXCEPTION 'Pengaturan tidak dikenal: %', p_key USING ERRCODE = '22023';
  END IF;
  IF p_value IS NULL OR jsonb_typeof(p_value) <> 'boolean' THEN
    RAISE EXCEPTION 'Nilai enforcement_enabled harus boolean.' USING ERRCODE = '22023';
  END IF;

  SELECT value INTO v_old FROM public.plan_settings WHERE key = p_key FOR UPDATE;
  INSERT INTO public.plan_settings (key, value, updated_by, updated_at) VALUES (p_key, p_value, auth.uid(), now())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at;

  RETURN jsonb_build_object('key', p_key, 'old_value', v_old, 'new_value', p_value);
END;
$function$;

DO $rb$
DECLARE n bigint;
BEGIN
  IF to_regclass('public.plan_setting_changes') IS NULL THEN
    RAISE NOTICE 'plan_setting_changes tidak ada: tidak ada yang dihapus.';
    RETURN;
  END IF;
  EXECUTE 'SELECT count(*) FROM public.plan_setting_changes' INTO n;
  IF n > 0 THEN
    RAISE NOTICE 'plan_setting_changes berisi % baris riwayat: tabel dan pelindung append-only dipertahankan.', n;
  ELSE
    DROP TABLE public.plan_setting_changes;
    DROP FUNCTION IF EXISTS public.bv2_plan_setting_changes_guard();
    RAISE NOTICE 'plan_setting_changes kosong: tabel dan pelindung dihapus.';
  END IF;
END
$rb$;
