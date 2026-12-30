-- Skema minimal untuk menguji hak panggil. Bukan skema Supabase.
-- Isi register_new_tenant_with_profile dan approve_stock_opname disalin dari database live (30 Des 2026).
-- Dua fungsi lain hanya rangka dengan signature yang sama, karena yang diuji hak panggilnya.
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE service_role NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);

CREATE TYPE public.user_role AS ENUM ('Admin / Owner', 'Bar');
CREATE TYPE public.opname_status AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED');
CREATE TABLE public.tenants (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text UNIQUE, company_name text, status text, plan_type text, is_pos_enabled boolean, updated_at timestamptz);
CREATE TABLE public.branches (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, code text, name text, is_central boolean, is_active boolean);
CREATE UNIQUE INDEX branches_tenant_code_key ON public.branches (tenant_id, code) WHERE code IS NOT NULL;
CREATE TABLE public.users (id uuid PRIMARY KEY, tenant_id uuid, branch_id uuid, name text, email text UNIQUE, role public.user_role, updated_at timestamptz);
CREATE TABLE public.stock_opnames (id bigint PRIMARY KEY, tenant_id uuid, status public.opname_status, approved_at timestamptz, approved_by uuid);

CREATE FUNCTION public.register_new_tenant_with_profile(p_name text, p_company_name text, p_admin_name text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_tenant_id uuid;
  v_branch_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH: Sesi pengguna tidak ditemukan.';
  END IF;
  SELECT email INTO v_email FROM auth.users WHERE id = v_uid;
  INSERT INTO public.tenants (name, company_name, status, plan_type, is_pos_enabled)
  VALUES (
    lower(regexp_replace(COALESCE(NULLIF(trim(p_name), ''), p_company_name, 'tenant'), '[^a-zA-Z0-9_-]+', '-', 'g')),
    COALESCE(NULLIF(trim(p_company_name), ''), 'Resto Baru'), 'ACTIVE', 'PRO', true
  )
  ON CONFLICT (name) DO UPDATE SET company_name = EXCLUDED.company_name, updated_at = now()
  RETURNING id INTO v_tenant_id;
  INSERT INTO public.branches (tenant_id, code, name, is_central, is_active)
  VALUES (v_tenant_id, 'BSD', 'BSD', true, true)
  RETURNING id INTO v_branch_id;
  INSERT INTO public.users (id, tenant_id, branch_id, name, email, role)
  VALUES (v_uid, v_tenant_id, v_branch_id,
    COALESCE(NULLIF(trim(p_admin_name), ''), split_part(COALESCE(v_email, 'owner'), '@', 1)),
    COALESCE(v_email, v_uid::text || '@barventis.local'), 'Admin / Owner'::public.user_role)
  ON CONFLICT (id) DO UPDATE
    SET tenant_id = EXCLUDED.tenant_id, branch_id = EXCLUDED.branch_id, name = EXCLUDED.name, role = EXCLUDED.role, updated_at = now();
  RETURN jsonb_build_object('status', 'success', 'tenant_id', v_tenant_id, 'branch_id', v_branch_id);
END;
$function$;

CREATE FUNCTION public.approve_stock_opname(p_opname_id bigint, p_approved_by uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $function$
DECLARE
  v_opname record;
BEGIN
  SELECT * INTO v_opname FROM public.stock_opnames WHERE id = p_opname_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Stock opname not found'; END IF;
  IF v_opname.status != 'SUBMITTED' THEN
    RAISE EXCEPTION 'Opname is not in SUBMITTED state (Current state: %)', v_opname.status;
  END IF;
  UPDATE public.stock_opnames SET status = 'APPROVED', approved_at = now(), approved_by = p_approved_by
  WHERE id = p_opname_id AND status = 'SUBMITTED';
  RETURN jsonb_build_object('success', true, 'message', 'Opname approved atomically');
END;
$function$;

CREATE FUNCTION public.atomic_record_purchase(p_tenant_id uuid, p_material_id bigint, p_supplier_id bigint, p_qty numeric, p_unit character varying, p_unit_price numeric, p_date date, p_destination text, p_input_by uuid, p_notes text, p_expired_date date)
 RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $$ SELECT '{}'::jsonb $$;
CREATE FUNCTION public.atomic_record_olah_bahan(p_tenant_id uuid, p_user_id uuid, p_location text, p_source_mat_id bigint, p_source_qty numeric, p_source_photo text, p_target_mat_id bigint, p_target_qty numeric, p_waste_qty numeric, p_waste_photo text)
 RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $$ SELECT '{}'::jsonb $$;
-- Kontrol: fungsi yang dipakai aplikasi tidak boleh ikut tertutup.
CREATE FUNCTION public.complete_opname_atomic(p_opname_id bigint) RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $$ SELECT '{}'::jsonb $$;

-- Hak panggil persis seperti di database live sebelum migrasi.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', r.sig);
  END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION public.register_new_tenant_with_profile(text, text, text) TO anon;
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
