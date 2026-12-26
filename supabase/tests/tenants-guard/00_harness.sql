-- Skema minimal untuk menguji pelindung kolom entitlement tabel tenants (bukan skema produksi).
-- Meniru jalur yang relevan: peran Supabase, hak tabel tingkat tabel, RLS tenants (kebijakan bv60 dan superadmin),
-- fungsi identitas bv2_*, dan fungsi is_super_admin().
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END $$;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;

CREATE TABLE public.users(id uuid PRIMARY KEY, tenant_id uuid, role text, is_active boolean DEFAULT true);
GRANT SELECT ON public.users TO anon, authenticated, service_role;

CREATE TABLE public.tenants(
  id uuid PRIMARY KEY, name text, company_name text,
  status text DEFAULT 'ACTIVE', plan_type text DEFAULT 'LANGKAH_AWAL',
  is_pos_enabled boolean DEFAULT false, pos_daily_limit integer DEFAULT 50, recipe_limit integer DEFAULT 50,
  pos_tax_rate numeric DEFAULT 0, pos_service_charge numeric DEFAULT 0, overhead_pct numeric DEFAULT 0.05,
  locked_until_month integer, locked_until_year integer, whatsapp_token varchar, updated_at timestamptz DEFAULT now());
-- Hak tingkat tabel penuh, seperti default Supabase (inilah sebabnya RLS saja tidak cukup untuk membatasi kolom).
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tenants TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.users TO service_role;

CREATE FUNCTION public.bv2_auth_tenant_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS
  $$ SELECT tenant_id FROM public.users WHERE id = auth.uid() AND is_active IS TRUE $$;
CREATE FUNCTION public.bv2_auth_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS
  $$ SELECT role::text FROM public.users WHERE id = auth.uid() AND is_active IS TRUE $$;
CREATE FUNCTION public.bv2_is_superadmin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS
  $$ SELECT EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid() AND is_active IS TRUE AND lower(role) IN ('super admin','superadmin')) $$;
-- Sama dengan definisi live.
CREATE FUNCTION public.is_super_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS
  $$ SELECT COALESCE(public.bv2_is_superadmin(), false) $$;
GRANT EXECUTE ON FUNCTION public.bv2_auth_tenant_id(), public.bv2_auth_role(), public.bv2_is_superadmin(), public.is_super_admin() TO anon, authenticated, service_role;

ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_read_policy ON public.tenants FOR SELECT TO public
  USING (id = public.bv2_auth_tenant_id() OR public.is_super_admin());
CREATE POLICY tenant_superadmin_policy ON public.tenants FOR ALL TO public USING (public.is_super_admin());
-- Salinan kebijakan live bv60_tenants_owner_update (role owner, admin, head bar, supervisor, superadmin).
CREATE POLICY bv60_tenants_owner_update ON public.tenants FOR UPDATE TO authenticated
  USING (id = public.bv2_auth_tenant_id() AND lower(COALESCE(public.bv2_auth_role(), '')) = ANY (ARRAY['owner','admin / owner','admin  owner','admin','head bar','supervisor','super admin','superadmin']))
  WITH CHECK (id = public.bv2_auth_tenant_id() AND lower(COALESCE(public.bv2_auth_role(), '')) = ANY (ARRAY['owner','admin / owner','admin  owner','admin','head bar','supervisor','super admin','superadmin']));

-- Pembantu uji.
CREATE SCHEMA testh;
GRANT USAGE ON SCHEMA testh TO PUBLIC;
CREATE FUNCTION testh.expect(label text, ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS NOT TRUE THEN RAISE EXCEPTION 'ASSERT GAGAL: %', label; END IF; RAISE NOTICE 'OK  %', label; END $$;
-- Menjalankan satu pernyataan sebagai peran tertentu; mengembalikan 'OK:<baris>' atau 'ERR:<SQLSTATE>'.
CREATE FUNCTION testh.run_as(p_role text, p_uid uuid, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  BEGIN
    PERFORM set_config('test.uid', coalesce(p_uid::text,''), true);
    EXECUTE format('SET LOCAL ROLE %I', p_role);
    EXECUTE p_sql;
    GET DIAGNOSTICS n = ROW_COUNT;
    EXECUTE 'RESET ROLE';
    RETURN 'OK:' || n;
  EXCEPTION WHEN OTHERS THEN
    RETURN 'ERR:' || SQLSTATE;
  END;
END $$;
-- Jalur SECURITY DEFINER (pemilik postgres), meniru fungsi sistem seperti delete_tenant_permanently.
CREATE FUNCTION testh.definer_set_status(p_tenant uuid, p_status text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS
  $$ BEGIN UPDATE public.tenants SET status = p_status WHERE id = p_tenant; END $$;
GRANT EXECUTE ON FUNCTION testh.definer_set_status(uuid,text) TO authenticated;
