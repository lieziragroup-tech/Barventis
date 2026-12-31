-- PL-12 (opsi D, dipilih Owner 28 Des 2026): jejak perubahan saklar penegakan global, tanpa menyentuh audit_logs.
-- audit_logs.tenant_id NOT NULL dan trigger validasinya mewajibkan tenant ada, sedangkan saklar bersifat global (tanpa tenant).
-- Maka jejaknya disimpan di tabel append-only tersendiri: plan_setting_changes (tanpa kolom tenant_id, jadi jalur hapus tenant
-- tidak menyentuhnya). set_plan_setting_v1 menulis satu baris per panggilan yang berhasil (termasuk panggilan tanpa perubahan nilai,
-- yang terlihat sebagai old_value = new_value). Bentuk hasil RPC tidak berubah.
-- Tidak mengubah perilaku tenant. Hanya Super Admin yang dapat membaca; tidak ada hak tulis langsung untuk klien.
-- Rollback: supabase/rollback/20261227000110_rollback_plan_setting_changes.sql

-- 1. Tabel jejak ----------------------------------------------------------------------------------------------------------
-- changed_at memakai clock_timestamp() (bukan now()) agar dua perubahan dalam satu transaksi tetap berurutan.
CREATE TABLE IF NOT EXISTS public.plan_setting_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL,
  old_value jsonb,
  new_value jsonb NOT NULL,
  changed_by uuid NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- 2. Pelindung append-only: UPDATE, DELETE, dan TRUNCATE ditolak untuk siapa pun (termasuk pemilik tabel). -------------------
-- Satu-satunya cara menghapus tabel ini adalah DROP TABLE pada rollback, yang berhenti bila riwayat sudah berisi.
CREATE OR REPLACE FUNCTION public.bv2_plan_setting_changes_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  RAISE EXCEPTION 'Riwayat perubahan pengaturan paket bersifat append-only.' USING ERRCODE = '42501';
END;
$function$;

DROP TRIGGER IF EXISTS bv2_plan_setting_changes_guard_trg ON public.plan_setting_changes;
CREATE TRIGGER bv2_plan_setting_changes_guard_trg
  BEFORE UPDATE OR DELETE ON public.plan_setting_changes
  FOR EACH ROW EXECUTE FUNCTION public.bv2_plan_setting_changes_guard();
DROP TRIGGER IF EXISTS bv2_plan_setting_changes_truncate_trg ON public.plan_setting_changes;
CREATE TRIGGER bv2_plan_setting_changes_truncate_trg
  BEFORE TRUNCATE ON public.plan_setting_changes
  FOR EACH STATEMENT EXECUTE FUNCTION public.bv2_plan_setting_changes_guard();

-- 3. Hak akses dan RLS: hanya Super Admin yang boleh membaca; tidak ada hak tulis untuk klien. -----------------------------------
ALTER TABLE public.plan_setting_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.plan_setting_changes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.plan_setting_changes TO authenticated;
DROP POLICY IF EXISTS plan_setting_changes_select_superadmin ON public.plan_setting_changes;
CREATE POLICY plan_setting_changes_select_superadmin ON public.plan_setting_changes
  FOR SELECT TO authenticated USING (public.is_super_admin());
REVOKE ALL ON FUNCTION public.bv2_plan_setting_changes_guard() FROM PUBLIC, anon, authenticated;

-- 4. set_plan_setting_v1: sama seperti versi TP-2, ditambah satu baris jejak dalam transaksi yang sama. ------------------------
-- Kunci yang dikenal tetap hanya enforcement_enabled, nilai wajib boolean. Hasil RPC tidak berubah.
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
  INSERT INTO public.plan_setting_changes (key, old_value, new_value, changed_by) VALUES (p_key, v_old, p_value, auth.uid());

  RETURN jsonb_build_object('key', p_key, 'old_value', v_old, 'new_value', p_value);
END;
$function$;

-- CREATE OR REPLACE mempertahankan hak akses yang ada; dinyatakan ulang agar migrasi ini mandiri dan idempoten.
REVOKE ALL ON FUNCTION public.set_plan_setting_v1(text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_plan_setting_v1(text, jsonb) TO authenticated;
