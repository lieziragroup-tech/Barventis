-- Skema minimal untuk menguji migrasi TP-1 (katalog paket dan langganan). Bukan skema produksi.
-- Meniru: peran Supabase, default ACL skema public (hak penuh ke anon/authenticated pada objek baru, sebab itulah
-- REVOKE eksplisit perlu diuji), fungsi identitas bv2_*, dan tabel yang dihitung sebagai pemakaian.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END $$;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;

-- Sama dengan default ACL live (OBSERVED pg_default_acl): objek baru di public langsung dapat hak penuh.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;

CREATE TABLE public.tenants(
  id uuid PRIMARY KEY, name text, company_name text,
  status text DEFAULT 'active', plan_type text DEFAULT 'LANGKAH_AWAL', updated_at timestamptz DEFAULT now());
CREATE TABLE public.users(id uuid PRIMARY KEY, tenant_id uuid, role text, is_active boolean DEFAULT true);
CREATE TABLE public.branches(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, code text, name text,
  is_central boolean DEFAULT false, is_active boolean DEFAULT true);
CREATE TABLE public.recipes(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, menu_name text, deleted_at timestamptz);
CREATE TABLE public.materials(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, branch_id uuid, name text,
  is_active boolean DEFAULT true);
CREATE TABLE public.pos_orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, created_at timestamptz DEFAULT now());

-- Sama dengan definisi live.
CREATE FUNCTION public.bv2_auth_tenant_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS
  $$ SELECT tenant_id FROM public.users WHERE id = auth.uid() AND is_active IS TRUE $$;
CREATE FUNCTION public.bv2_auth_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS
  $$ SELECT role::text FROM public.users WHERE id = auth.uid() AND is_active IS TRUE $$;
CREATE FUNCTION public.bv2_is_superadmin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS
  $$ SELECT COALESCE(replace(replace(lower(trim(public.bv2_auth_role())), ' ', ''), '_', '') = 'superadmin', false) $$;
CREATE FUNCTION public.is_super_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS
  $$ SELECT COALESCE(public.bv2_is_superadmin(), false) $$;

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
-- Mengevaluasi satu ekspresi sebagai peran tertentu; mengembalikan teks hasil, '<null>', atau 'ERR:<SQLSTATE>'.
CREATE FUNCTION testh.call_as(p_role text, p_uid uuid, p_expr text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  BEGIN
    PERFORM set_config('test.uid', coalesce(p_uid::text,''), true);
    EXECUTE format('SET LOCAL ROLE %I', p_role);
    EXECUTE 'SELECT (' || p_expr || ')::text' INTO v;
    EXECUTE 'RESET ROLE';
    RETURN coalesce(v, '<null>');
  EXCEPTION WHEN OTHERS THEN
    RETURN 'ERR:' || SQLSTATE;
  END;
END $$;
