-- 30 Des 2026 - D3: stok satu perusahaan tidak boleh diubah oleh akun perusahaan lain.
--
-- deduct_stock_atomic hanya memeriksa cabang, dan atomic_deduct_fefo hanya memeriksa p_tenant_id kiriman
-- pemanggil, bukan pemilik bahan. Keduanya SECURITY DEFINER, jadi RLS tidak ikut menjaga. Banyak fungsi lain
-- juga menulis dua tabel ini, jadi penjaganya dipasang di tabel, bukan di tiap fungsi.
--
-- Tetap boleh: akun perusahaan pemilik baris, Super Admin, dan proses tanpa sesi pengguna
-- (service_role, migrasi, pendaftaran). Batas cabang tidak berubah.
-- anon juga tanpa auth.uid(); pada 30 Des 2026 anon tidak punya EXECUTE pada fungsi penulis stok mana pun.
--
-- Tidak mengubah data atau isi fungsi yang ada.
-- Rollback: supabase/rollback/20261230000001_rollback_guard_stock_tenant.sql
-- Uji: supabase/tests/guard-stock-tenant/run.sh
--
-- Diterapkan ke database live 30 Des 2026 sebagai 20261230050543 guard_stock_tenant.

BEGIN;

CREATE OR REPLACE FUNCTION public.bv2_guard_stock_tenant()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_tenant uuid;
  v_foreign boolean := false;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.bv2_is_superadmin() THEN
    v_tenant := public.bv2_auth_tenant_id();
    IF TG_OP <> 'INSERT' THEN
      v_foreign := OLD.tenant_id IS DISTINCT FROM v_tenant;
    END IF;
    IF TG_OP <> 'DELETE' THEN
      v_foreign := v_foreign OR NEW.tenant_id IS DISTINCT FROM v_tenant;
    END IF;
    IF v_foreign THEN
      RAISE EXCEPTION 'AUTH: Stok milik perusahaan lain tidak boleh diubah.' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END
$function$;

REVOKE EXECUTE ON FUNCTION public.bv2_guard_stock_tenant() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS bv2_guard_stock_tenant_trg ON public.materials;
CREATE TRIGGER bv2_guard_stock_tenant_trg
  BEFORE INSERT OR UPDATE OR DELETE ON public.materials
  FOR EACH ROW EXECUTE FUNCTION public.bv2_guard_stock_tenant();

DROP TRIGGER IF EXISTS bv2_guard_stock_tenant_trg ON public.material_batches;
CREATE TRIGGER bv2_guard_stock_tenant_trg
  BEFORE INSERT OR UPDATE OR DELETE ON public.material_batches
  FOR EACH ROW EXECUTE FUNCTION public.bv2_guard_stock_tenant();

COMMIT;
