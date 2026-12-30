-- Skema minimal untuk menguji batas perusahaan pada stok. Bukan skema Supabase.
-- Isi fungsi dan trigger cabang disalin dari database live (30 Des 2026).
DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;

CREATE TABLE public.users (id uuid PRIMARY KEY, tenant_id uuid, branch_id uuid, role text, is_active boolean DEFAULT true);
CREATE TABLE public.materials (id bigint PRIMARY KEY, tenant_id uuid, branch_id uuid, name text, qty_resto numeric DEFAULT 0, qty_central numeric DEFAULT 0, updated_at timestamptz);
CREATE TABLE public.material_batches (id bigint PRIMARY KEY, tenant_id uuid, branch_id uuid, material_id bigint, status text, expired_date date, qty_resto numeric DEFAULT 0, qty_central numeric DEFAULT 0);

CREATE FUNCTION public.bv2_auth_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
  AS $$ SELECT role::text FROM public.users WHERE id = auth.uid() AND is_active IS TRUE $$;
CREATE FUNCTION public.bv2_auth_tenant_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
  AS $$ SELECT tenant_id FROM public.users WHERE id = auth.uid() AND is_active IS TRUE $$;
CREATE FUNCTION public.bv2_auth_branch_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
  AS $$ SELECT branch_id FROM public.users WHERE id = auth.uid() AND is_active IS TRUE $$;
CREATE FUNCTION public.bv2_is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
  AS $$ SELECT COALESCE(lower(regexp_replace(trim(public.bv2_auth_role()), '\s+', ' ', 'g')) IN ('owner', 'admin', 'admin / owner', 'admin owner', 'superadmin', 'super admin', 'super_admin'), false) $$;
CREATE FUNCTION public.bv2_is_superadmin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
  AS $$ SELECT COALESCE(replace(replace(lower(trim(public.bv2_auth_role())), ' ', ''), '_', '') = 'superadmin', false) $$;

CREATE FUNCTION public.bv2_assert_branch_access(p_target_branch_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE v_auth_branch uuid;
BEGIN
  IF auth.uid() IS NULL OR public.bv2_is_admin() OR public.bv2_is_superadmin() THEN RETURN; END IF;
  v_auth_branch := public.bv2_auth_branch_id();
  IF v_auth_branch IS NULL THEN RAISE EXCEPTION 'Akses cabang ditolak: tanpa branch_id.' USING ERRCODE = '42501'; END IF;
  IF p_target_branch_id IS DISTINCT FROM v_auth_branch THEN RAISE EXCEPTION 'Akses cabang ditolak: lintas cabang.' USING ERRCODE = '42501'; END IF;
END $$;

CREATE FUNCTION public.bv_assert_tenant_scope_v21(p_tenant_id uuid, p_owner_only boolean DEFAULT false) RETURNS boolean LANGUAGE plpgsql STABLE SET search_path TO 'public', 'pg_temp' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN true; END IF;
  IF COALESCE(public.bv2_is_superadmin(), false) THEN RETURN true; END IF;
  IF p_tenant_id IS DISTINCT FROM public.bv2_auth_tenant_id() THEN RAISE EXCEPTION 'AUTH: Tenant tidak sesuai.' USING ERRCODE = '42501'; END IF;
  IF COALESCE(p_owner_only, false) AND NOT COALESCE(public.bv2_is_admin(), false) THEN RAISE EXCEPTION 'AUTH: Hanya Owner.' USING ERRCODE = '42501'; END IF;
  RETURN true;
END $$;

CREATE FUNCTION public.deduct_stock_atomic(p_material_id bigint, p_deduct_qty numeric) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE v_mat record;
BEGIN
  SELECT id, branch_id INTO v_mat FROM public.materials WHERE id = p_material_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Material tidak ditemukan.'; END IF;
  PERFORM public.bv2_assert_branch_access(v_mat.branch_id);
  UPDATE public.materials SET qty_resto = qty_resto - p_deduct_qty, updated_at = now() WHERE id = p_material_id;
END $$;

CREATE FUNCTION public.atomic_deduct_fefo(p_tenant_id uuid, p_material_id bigint, p_qty_to_deduct numeric, p_location text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
DECLARE
  bv_guard_s2 boolean := public.bv_assert_tenant_scope_v21(p_tenant_id, false);
  v_batch record;
  v_remaining numeric := p_qty_to_deduct;
  v_deducted_from_batch numeric;
BEGIN
  FOR v_batch IN SELECT * FROM public.material_batches
    WHERE material_id = p_material_id AND tenant_id = p_tenant_id AND status IN ('ACTIVE', 'active')
      AND ((p_location = 'RESTO' AND qty_resto > 0) OR (p_location = 'CENTRAL' AND qty_central > 0))
    ORDER BY expired_date ASC FOR UPDATE
  LOOP
    IF v_remaining <= 0 THEN EXIT; END IF;
    IF p_location = 'RESTO' THEN
      v_deducted_from_batch := LEAST(v_batch.qty_resto, v_remaining);
      UPDATE public.material_batches SET qty_resto = qty_resto - v_deducted_from_batch WHERE id = v_batch.id;
    ELSE
      v_deducted_from_batch := LEAST(v_batch.qty_central, v_remaining);
      UPDATE public.material_batches SET qty_central = qty_central - v_deducted_from_batch WHERE id = v_batch.id;
    END IF;
    v_remaining := v_remaining - v_deducted_from_batch;
  END LOOP;
  IF p_location = 'RESTO' THEN
    UPDATE public.materials SET qty_resto = qty_resto - (p_qty_to_deduct - v_remaining) WHERE id = p_material_id;
  ELSE
    UPDATE public.materials SET qty_central = qty_central - (p_qty_to_deduct - v_remaining) WHERE id = p_material_id;
  END IF;
  IF v_remaining > 0 THEN
    IF p_location = 'RESTO' THEN
      UPDATE public.materials SET qty_resto = qty_resto - v_remaining WHERE id = p_material_id;
    ELSE
      UPDATE public.materials SET qty_central = qty_central - v_remaining WHERE id = p_material_id;
    END IF;
  END IF;
  RETURN jsonb_build_object('success', true, 'unfulfilled_qty', v_remaining);
END $$;

-- Trigger cabang yang sudah ada di live (bagian yang relevan untuk dua tabel ini).
CREATE FUNCTION public.bv2_enforce_branch_integrity() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.bv2_is_admin() AND NOT public.bv2_is_superadmin() THEN
    IF public.bv2_auth_branch_id() IS NOT NULL AND NEW.branch_id IS DISTINCT FROM public.bv2_auth_branch_id() THEN
      RAISE EXCEPTION 'Akses cabang ditolak: non-admin lintas cabang.' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_bv2_enforce_branch_integrity BEFORE INSERT OR UPDATE ON public.materials FOR EACH ROW EXECUTE FUNCTION public.bv2_enforce_branch_integrity();
CREATE TRIGGER trg_bv2_enforce_branch_integrity BEFORE INSERT OR UPDATE ON public.material_batches FOR EACH ROW EXECUTE FUNCTION public.bv2_enforce_branch_integrity();

GRANT USAGE ON SCHEMA public, auth TO authenticated;
