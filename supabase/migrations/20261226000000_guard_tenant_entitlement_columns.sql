-- 26 Des 2026 - T13 / FR-H1 / PX-16: kolom entitlement tabel tenants tidak boleh diubah oleh role tenant.
--
-- Temuan (OBSERVED pada database live 26 Des 2026): kebijakan RLS bv60_tenants_owner_update mengizinkan role
-- owner, admin, head bar, supervisor, dan superadmin meng-UPDATE baris tenants miliknya, dan role authenticated
-- punya hak UPDATE tingkat tabel tanpa trigger pelindung. Akibatnya plan_type, pos_daily_limit, recipe_limit,
-- dan status dapat diubah lewat panggilan REST langsung. UI Owner tidak menyediakan kontrol ini; Superadmin
-- menulisnya lewat tabel langsung (SuperAdminPanel.jsx), sehingga pelindung harus meloloskan is_super_admin().
--
-- Perubahan: trigger BEFORE UPDATE yang menolak (42501) perubahan nilai keempat kolom itu kecuali oleh
-- Superadmin, service_role, atau pemilik database (jalur migrasi, konsol, dan fungsi SECURITY DEFINER).
-- UPDATE yang menulis nilai sama dengan nilai lama tidak ditolak. Kolom lain (company_name, overhead_pct,
-- pos_tax_rate, pos_service_charge, pos_template_id, locked_until_*, is_pos_enabled, whatsapp_*) tidak berubah
-- perilakunya. Aditif: tidak ada perubahan kebijakan RLS, hak akses, atau data.
--
-- Tidak termasuk (ditunda): pencabutan baca whatsapp_token (FR-H3). api.js memakai select('*') pada tenants
-- (getTenantSettings, updateTenantSettings, SuperAdminPanel), sehingga mencabut hak SELECT kolom itu akan
-- merusak aplikasi. Saat ini 0 dari 10 tenant memiliki token terisi.
--
-- Rollback: supabase/rollback/20261226000000_rollback_guard_tenant_entitlement_columns.sql
-- Uji: PGHOST=<host> PGPORT=5432 PGUSER=postgres bash supabase/tests/tenants-guard/run.sh

CREATE OR REPLACE FUNCTION public.bv2_guard_tenant_entitlement()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NEW.plan_type IS DISTINCT FROM OLD.plan_type
     OR NEW.pos_daily_limit IS DISTINCT FROM OLD.pos_daily_limit
     OR NEW.recipe_limit IS DISTINCT FROM OLD.recipe_limit
     OR NEW.status IS DISTINCT FROM OLD.status THEN
    IF current_user IN ('postgres', 'supabase_admin', 'service_role') OR public.is_super_admin() THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Paket, batas, dan status tenant hanya dapat diubah oleh Superadmin.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS bv2_guard_tenant_entitlement_trg ON public.tenants;
CREATE TRIGGER bv2_guard_tenant_entitlement_trg
  BEFORE UPDATE ON public.tenants
  FOR EACH ROW EXECUTE FUNCTION public.bv2_guard_tenant_entitlement();
