BEGIN;

ALTER TABLE public.users ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
UPDATE public.users SET is_active = true WHERE is_active IS NULL;
ALTER TABLE public.users ALTER COLUMN is_active SET DEFAULT true, ALTER COLUMN is_active SET NOT NULL;

-- Managed invitations are independent of the legacy invitations table and its grants.
CREATE TABLE public.managed_staff_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL,
  email text NOT NULL,
  role public.user_role NOT NULL CHECK (role::text IN ('Head Bar', 'Bar', 'Central', 'Purchasing')),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  used_by uuid,
  used_at timestamptz,
  CHECK ((used_at IS NULL) = (used_by IS NULL))
);
CREATE INDEX managed_staff_invites_tenant_email ON public.managed_staff_invitations (tenant_id, email);
ALTER TABLE public.managed_staff_invitations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.managed_staff_invitations FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.bv2_auth_tenant_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT tenant_id FROM public.users WHERE id = auth.uid() AND is_active IS TRUE
$$;
CREATE OR REPLACE FUNCTION public.bv2_auth_branch_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT branch_id FROM public.users WHERE id = auth.uid() AND is_active IS TRUE
$$;
CREATE OR REPLACE FUNCTION public.bv2_auth_role() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT role::text FROM public.users WHERE id = auth.uid() AND is_active IS TRUE
$$;
CREATE OR REPLACE FUNCTION public.get_auth_tenant_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT public.bv2_auth_tenant_id() $$;
CREATE OR REPLACE FUNCTION public.get_my_tenant_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT public.bv2_auth_tenant_id() $$;
CREATE OR REPLACE FUNCTION public.current_tenant_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT public.bv2_auth_tenant_id() $$;
CREATE OR REPLACE FUNCTION public."current_role"() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT public.bv2_auth_role() $$;

CREATE FUNCTION public.staff_role_label_v19(p_role text, p_sub_role text DEFAULT NULL)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE
    WHEN lower(trim(p_role)) = 'head bar' OR (lower(trim(p_role)) IN ('bar', 'barista')
      AND replace(lower(trim(p_sub_role)), '_', ' ') = 'head bar') THEN 'Head Bar'
    WHEN lower(trim(p_role)) IN ('bar', 'barista', 'rekan bar') THEN 'Bar'
    WHEN lower(trim(p_role)) = 'central' THEN 'Central'
    WHEN lower(trim(p_role)) = 'purchasing' THEN 'Purchasing'
  END
$$;

CREATE OR REPLACE FUNCTION public.internal_actor_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN lower(trim(role::text)) IN ('super admin', 'superadmin', 'super_admin') THEN 'superadmin'
    WHEN lower(trim(role::text)) IN ('owner', 'admin', 'admin / owner', 'admin  owner') THEN 'owner'
    WHEN public.staff_role_label_v19(role::text, sub_role) = 'Head Bar' THEN 'head_bar'
    ELSE lower(public.staff_role_label_v19(role::text, sub_role))
  END
  FROM public.users WHERE id = auth.uid() AND is_active IS TRUE
$$;

CREATE FUNCTION public.staff_account_is_available_v19()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT NOT EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid() AND is_active IS FALSE)
$$;

CREATE FUNCTION public.assert_staff_account_active_v19()
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public.staff_account_is_available_v19() THEN
    RAISE EXCEPTION 'Akun staf sudah dinonaktifkan.' USING ERRCODE = '42501';
  END IF;
END;
$$;

-- Hosted projects may reserve Storage policy DDL for a separate owner role.
-- Data API deactivation remains independent of the optional Storage policy.
DO $storage_guard$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'storage' AND c.relname = 'objects'
      AND has_schema_privilege(n.oid, 'USAGE') AND pg_has_role(c.relowner, 'USAGE')
  ) THEN
    RAISE NOTICE 'STAFF_STORAGE_GUARD_PENDING: pasang policy Storage melalui role yang berwenang.';
    RETURN;
  END IF;

  CREATE POLICY active_staff_storage_v19 ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
  USING ((SELECT public.staff_account_is_available_v19()))
  WITH CHECK ((SELECT public.staff_account_is_available_v19()));
END;
$storage_guard$;

-- Data API evaluates this even for legacy security-definer RPCs that read users directly.
-- Preserve a separately configured authenticator pre-request function if one exists.
DO $configure$
DECLARE
  v_previous text;
  v_schema text;
  v_function text;
  v_previous_call text := '';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticator') THEN RETURN; END IF;
  SELECT substr(setting, length('pgrst.db_pre_request=') + 1) INTO v_previous
  FROM pg_db_role_setting settings
  CROSS JOIN LATERAL unnest(settings.setconfig) AS options(setting)
  WHERE settings.setdatabase IN (0, (SELECT oid FROM pg_database WHERE datname = current_database()))
    AND settings.setrole IN (0, (SELECT oid FROM pg_roles WHERE rolname = 'authenticator'))
    AND setting LIKE 'pgrst.db_pre_request=%'
  ORDER BY (settings.setrole <> 0 AND settings.setdatabase <> 0) DESC,
    (settings.setrole <> 0) DESC, (settings.setdatabase <> 0) DESC LIMIT 1;

  IF nullif(btrim(v_previous), '') IS NOT NULL AND v_previous <> 'public.staff_account_pre_request_v19' THEN
    SELECT n.nspname, p.proname INTO STRICT v_schema, v_function
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE p.oid = to_regprocedure(v_previous || '()');
    v_previous_call := format('PERFORM %I.%I();', v_schema, v_function);
  END IF;

  EXECUTE format('CREATE FUNCTION public.staff_account_pre_request_v19() RETURNS void
    LANGUAGE plpgsql SET search_path = public, pg_temp AS %L',
    'BEGIN PERFORM public.assert_staff_account_active_v19(); ' || v_previous_call || ' END;');
  REVOKE ALL ON FUNCTION public.staff_account_pre_request_v19() FROM PUBLIC;
  GRANT EXECUTE ON FUNCTION public.staff_account_pre_request_v19() TO authenticated, anon, service_role;
  EXECUTE format('ALTER ROLE authenticator IN DATABASE %I SET pgrst.db_pre_request TO %L',
    current_database(), 'public.staff_account_pre_request_v19');
END;
$configure$;

CREATE FUNCTION public.managed_staff_owner_tenant_v19()
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_tenant uuid := public.bv2_auth_tenant_id();
BEGIN
  IF public.internal_actor_role() IS DISTINCT FROM 'owner' OR v_tenant IS NULL THEN
    RAISE EXCEPTION 'Pengelolaan staf hanya untuk Owner tenant.' USING ERRCODE = '42501';
  END IF;
  RETURN v_tenant;
END;
$$;

CREATE FUNCTION public.validate_staff_assignment_v19(p_tenant_id uuid, p_branch_id uuid, p_role text)
RETURNS void LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF p_role IS NULL OR p_role NOT IN ('Head Bar', 'Bar', 'Central', 'Purchasing') THEN
    RAISE EXCEPTION 'Pilih salah satu role operasional.' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM public.branches b WHERE b.id = p_branch_id
    AND b.tenant_id = p_tenant_id AND b.is_active IS TRUE
    AND (p_role = 'Purchasing' OR (b.is_central IS TRUE) = (p_role = 'Central'))
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cabang aktif tidak sesuai dengan tenant atau role yang dipilih.' USING ERRCODE = '22023';
  END IF;
END;
$$;

CREATE FUNCTION public.managed_staff_profile_v19(p_profile public.users)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object('id', p_profile.id, 'name', p_profile.name, 'email', p_profile.email,
    'role', public.staff_role_label_v19(p_profile.role::text, p_profile.sub_role),
    'branch_id', p_profile.branch_id, 'is_active', p_profile.is_active, 'created_at', p_profile.created_at)
$$;

CREATE FUNCTION public.list_managed_staff_v19()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_tenant uuid := public.managed_staff_owner_tenant_v19();
BEGIN
  RETURN (SELECT coalesce(jsonb_agg(public.managed_staff_profile_v19(u) ORDER BY u.name, u.id), '[]'::jsonb)
    FROM public.users u WHERE u.tenant_id = v_tenant AND public.staff_role_label_v19(u.role::text, u.sub_role) IS NOT NULL);
END;
$$;

CREATE FUNCTION public.list_managed_staff_invites_v19()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_tenant uuid := public.managed_staff_owner_tenant_v19();
BEGIN
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'role', i.role,
    'branch_id', i.branch_id, 'created_at', i.created_at, 'expires_at', i.expires_at,
    'used_at', i.used_at) ORDER BY i.created_at DESC, i.id), '[]'::jsonb)
    FROM public.managed_staff_invitations i WHERE i.tenant_id = v_tenant);
END;
$$;

CREATE FUNCTION public.create_managed_staff_invite_v19(p_email text, p_role text, p_branch_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_tenant uuid := public.managed_staff_owner_tenant_v19();
  v_email text := lower(btrim(p_email));
  v_actor uuid := auth.uid();
  v_invite public.managed_staff_invitations%ROWTYPE;
BEGIN
  IF v_email IS NULL OR length(v_email) > 254 OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
    RAISE EXCEPTION 'Email undangan tidak valid.' USING ERRCODE = '22023';
  END IF;
  PERFORM public.validate_staff_assignment_v19(v_tenant, p_branch_id, p_role);
  PERFORM pg_advisory_xact_lock(hashtextextended('managed-staff-invite:' || v_tenant::text || ':' || v_email, 0));
  IF EXISTS (SELECT 1 FROM public.users WHERE tenant_id = v_tenant AND lower(email) = v_email) THEN
    RAISE EXCEPTION 'Email sudah terdaftar pada tenant ini. Periksa daftar pengguna.' USING ERRCODE = '23505';
  END IF;
  IF EXISTS (SELECT 1 FROM public.managed_staff_invitations WHERE tenant_id = v_tenant AND email = v_email
    AND used_at IS NULL AND expires_at > now()) THEN
    RAISE EXCEPTION 'Undangan aktif untuk email ini sudah ada.' USING ERRCODE = '23505';
  END IF;
  INSERT INTO public.managed_staff_invitations (tenant_id, branch_id, email, role, created_by)
  VALUES (v_tenant, p_branch_id, v_email, p_role::public.user_role, v_actor) RETURNING * INTO v_invite;
  INSERT INTO public.audit_logs (tenant_id, user_id, actor_name, action, description, table_name, target_id, details)
  SELECT v_tenant, v_actor, u.name, 'STAFF_INVITE_CREATED', 'Owner membuat undangan staf.',
    'managed_staff_invitations', v_invite.id::text, jsonb_build_object('branch_id', p_branch_id, 'role', p_role)
  FROM public.users u WHERE u.id = v_actor;
  RETURN jsonb_build_object('id', v_invite.id, 'token', v_invite.token, 'email', v_invite.email,
    'role', v_invite.role, 'branch_id', v_invite.branch_id, 'expires_at', v_invite.expires_at);
END;
$$;

CREATE FUNCTION public.inspect_managed_staff_invite_v19(p_token uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object('email', i.email, 'role', i.role, 'expires_at', i.expires_at)
  FROM public.managed_staff_invitations i
  JOIN public.branches b ON b.id = i.branch_id AND b.tenant_id = i.tenant_id AND b.is_active IS TRUE
  WHERE i.token = p_token AND i.used_at IS NULL AND i.expires_at > now()
    AND (i.role::text = 'Purchasing' OR (b.is_central IS TRUE) = (i.role::text = 'Central'))
$$;

CREATE FUNCTION public.update_managed_staff_v19(p_user_id uuid, p_role text, p_branch_id uuid, p_is_active boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_tenant uuid := public.managed_staff_owner_tenant_v19();
  v_actor uuid := auth.uid();
  v_before public.users%ROWTYPE;
  v_after public.users%ROWTYPE;
BEGIN
  SELECT * INTO v_before FROM public.users WHERE id = p_user_id AND tenant_id = v_tenant
    AND public.staff_role_label_v19(role::text, sub_role) IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Akun operasional tidak ditemukan pada tenant ini.' USING ERRCODE = '42501';
  END IF;
  IF p_is_active IS NULL THEN RAISE EXCEPTION 'Status akun wajib diisi.' USING ERRCODE = '22023'; END IF;
  IF NOT v_before.is_active AND p_is_active THEN
    RAISE EXCEPTION 'Pengaktifan kembali akun tidak tersedia pada alur ini.' USING ERRCODE = '42501';
  END IF;
  IF p_is_active OR p_role IS DISTINCT FROM public.staff_role_label_v19(v_before.role::text, v_before.sub_role)
    OR p_branch_id IS DISTINCT FROM v_before.branch_id THEN
    PERFORM public.validate_staff_assignment_v19(v_tenant, p_branch_id, p_role);
  END IF;
  IF ROW(p_role, p_branch_id, p_is_active) IS NOT DISTINCT FROM
    ROW(public.staff_role_label_v19(v_before.role::text, v_before.sub_role), v_before.branch_id, v_before.is_active) THEN
    RETURN public.managed_staff_profile_v19(v_before);
  END IF;
  UPDATE public.users SET role = p_role::public.user_role, branch_id = p_branch_id, is_active = p_is_active,
    sub_role = replace(upper(p_role), ' ', '_'), updated_at = now()
  WHERE id = v_before.id RETURNING * INTO v_after;

  INSERT INTO public.audit_logs (tenant_id, user_id, actor_name, action, description, table_name, target_id, old_data, new_data)
  SELECT v_tenant, v_actor, u.name,
    CASE WHEN NOT p_is_active AND v_before.is_active THEN 'STAFF_DEACTIVATED' ELSE 'STAFF_UPDATED' END,
    'Owner mengubah akses staf.', 'users', v_after.id::text,
    jsonb_build_object('role', v_before.role, 'sub_role', v_before.sub_role, 'branch_id', v_before.branch_id, 'is_active', v_before.is_active),
    jsonb_build_object('role', v_after.role, 'sub_role', v_after.sub_role, 'branch_id', v_after.branch_id, 'is_active', v_after.is_active)
  FROM public.users u WHERE u.id = v_actor;
  RETURN public.managed_staff_profile_v19(v_after);
END;
$$;

CREATE FUNCTION public.resolve_legacy_staff_invite_v19(p_token uuid)
RETURNS public.invitations LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_role text;
  v_invite public.invitations%ROWTYPE;
  v_creator public.users%ROWTYPE;
BEGIN
  SELECT * INTO v_invite FROM public.invitations WHERE token = p_token FOR UPDATE;
  IF NOT FOUND OR v_invite.is_used IS TRUE OR v_invite.expires_at IS NULL OR v_invite.expires_at <= now() THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_creator FROM public.users WHERE id = v_invite.created_by AND is_active IS TRUE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  v_role := public.staff_role_label_v19(v_invite.invite_role::text, NULL);
  IF lower(trim(v_creator.role::text)) NOT IN ('super admin', 'superadmin', 'super_admin') THEN
    IF v_creator.tenant_id IS DISTINCT FROM v_invite.tenant_id OR v_role IS NULL OR NOT coalesce((
      lower(trim(v_creator.role::text)) IN ('owner', 'admin', 'admin / owner', 'admin  owner') OR
      (public.staff_role_label_v19(v_creator.role::text, v_creator.sub_role) = 'Head Bar' AND v_role = 'Bar'
        AND v_creator.branch_id IS NOT DISTINCT FROM v_invite.branch_id)
    ), false) THEN RETURN NULL; END IF;
  END IF;
  IF v_role IS NOT NULL THEN
    PERFORM public.validate_staff_assignment_v19(v_invite.tenant_id, v_invite.branch_id, v_role);
  ELSIF lower(trim(v_invite.invite_role::text)) NOT IN ('owner', 'admin / owner', 'admin  owner') OR v_invite.branch_id IS NOT NULL THEN
    RETURN NULL;
  END IF;
  RETURN v_invite;
END;
$$;

CREATE FUNCTION public.redeem_managed_staff_invite_v19()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_managed_token text := NEW.raw_user_meta_data->>'managed_staff_invite_token';
  v_token text := coalesce(v_managed_token, NEW.raw_user_meta_data->>'invite_token');
  v_invite public.managed_staff_invitations%ROWTYPE;
  v_legacy_invite public.invitations%ROWTYPE;
  v_name text := nullif(btrim(NEW.raw_user_meta_data->>'name'), '');
BEGIN
  IF v_token IS NULL THEN
    IF NEW.raw_app_meta_data->>'barventis_trusted_provisioning' = 'true'
      OR session_user IN ('postgres', 'service_role', 'supabase_admin') THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'Pendaftaran Barventis memerlukan undangan.' USING ERRCODE = '42501';
  END IF;
  IF v_token !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'Undangan staf tidak valid.' USING ERRCODE = '22023';
  END IF;
  IF v_managed_token IS NULL THEN
    v_legacy_invite := public.resolve_legacy_staff_invite_v19(v_token::uuid);
    IF v_legacy_invite.id IS NULL OR v_name IS NULL OR length(v_name) > 120 OR NEW.email IS NULL THEN
      RAISE EXCEPTION 'Undangan staf tidak valid atau sudah dipakai.' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.users (id, tenant_id, branch_id, name, email, role, sub_role)
    VALUES (NEW.id, v_legacy_invite.tenant_id, v_legacy_invite.branch_id, v_name, lower(btrim(NEW.email)),
      v_legacy_invite.invite_role, replace(upper(v_legacy_invite.invite_role::text), ' ', '_'));
    UPDATE public.invitations SET is_used = true WHERE id = v_legacy_invite.id;
    INSERT INTO public.audit_logs (tenant_id, user_id, actor_name, action, description, table_name, target_id, details)
    VALUES (v_legacy_invite.tenant_id, NEW.id, v_name, 'STAFF_INVITE_REDEEMED', 'Pendaftaran melalui undangan lama.',
      'invitations', v_legacy_invite.id::text, jsonb_build_object('branch_id', v_legacy_invite.branch_id, 'role', v_legacy_invite.invite_role));
    RETURN NEW;
  END IF;
  SELECT * INTO v_invite FROM public.managed_staff_invitations WHERE token = v_token::uuid FOR UPDATE;
  IF NOT FOUND OR v_invite.used_at IS NOT NULL OR v_invite.expires_at <= now()
    OR v_invite.email IS DISTINCT FROM lower(btrim(NEW.email)) OR v_name IS NULL OR length(v_name) > 120 THEN
    RAISE EXCEPTION 'Undangan staf atau email tidak valid.' USING ERRCODE = '22023';
  END IF;
  PERFORM public.validate_staff_assignment_v19(v_invite.tenant_id, v_invite.branch_id, v_invite.role::text);
  INSERT INTO public.users (id, tenant_id, branch_id, name, email, role, sub_role)
  VALUES (NEW.id, v_invite.tenant_id, v_invite.branch_id, v_name, v_invite.email, v_invite.role,
    replace(upper(v_invite.role::text), ' ', '_'))
  ON CONFLICT (id) DO UPDATE SET tenant_id = EXCLUDED.tenant_id, branch_id = EXCLUDED.branch_id,
    name = EXCLUDED.name, email = EXCLUDED.email, role = EXCLUDED.role, sub_role = EXCLUDED.sub_role
  WHERE public.users.tenant_id IS NOT DISTINCT FROM EXCLUDED.tenant_id
    AND public.staff_role_label_v19(public.users.role::text, public.users.sub_role) IS NOT NULL
    AND public.users.is_active IS TRUE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Profil terkait tidak dapat digunakan.' USING ERRCODE = '42501'; END IF;
  UPDATE public.managed_staff_invitations SET used_at = now(), used_by = NEW.id WHERE id = v_invite.id;
  INSERT INTO public.audit_logs (tenant_id, user_id, actor_name, action, description, table_name, target_id, details)
  VALUES (v_invite.tenant_id, NEW.id, v_name, 'STAFF_INVITE_REDEEMED', 'Pendaftaran melalui undangan staf.',
    'managed_staff_invitations', v_invite.id::text, jsonb_build_object('branch_id', v_invite.branch_id, 'role', v_invite.role));
  RETURN NEW;
END;
$$;

-- Some deployed projects already provision all Auth users with a legacy trigger.
-- Route both kinds of staff invitations to this migration before that fallback writes a profile.
DO $legacy_auth_trigger$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'auth.users'::regclass AND tgname = 'on_auth_user_created'
      AND tgfoid = to_regprocedure('public.handle_new_user()') AND tgtype = 5 AND tgqual IS NULL AND tgenabled = 'O') THEN
    CREATE OR REPLACE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW
    WHEN (NEW.raw_user_meta_data->>'managed_staff_invite_token' IS NULL AND NEW.raw_user_meta_data->>'invite_token' IS NULL
      AND NEW.raw_app_meta_data->>'barventis_trusted_provisioning' = 'true')
    EXECUTE FUNCTION public.handle_new_user();
  END IF;
END;
$legacy_auth_trigger$;

CREATE TRIGGER zz_redeem_managed_staff_invite_v19 AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.redeem_managed_staff_invite_v19();

-- Backward-compatible registration for the old invitation client. The Auth profile
-- and invitation, neither browser edit fields nor old permissive RLS, define access.
CREATE FUNCTION public.accept_legacy_staff_profile_v19(p_profile public.users)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_token text;
  v_email text;
  v_invite public.invitations%ROWTYPE;
BEGIN
  IF p_profile.id IS DISTINCT FROM auth.uid() OR p_profile.is_active IS NOT TRUE THEN RETURN false; END IF;
  SELECT raw_user_meta_data->>'invite_token', email INTO v_token, v_email FROM auth.users WHERE id = p_profile.id;
  IF v_token IS NULL OR v_token !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN false;
  END IF;
  v_invite := public.resolve_legacy_staff_invite_v19(v_token::uuid);
  IF v_invite.id IS NULL
    OR p_profile.tenant_id IS DISTINCT FROM v_invite.tenant_id OR p_profile.branch_id IS DISTINCT FROM v_invite.branch_id
    OR p_profile.role IS DISTINCT FROM v_invite.invite_role OR lower(p_profile.email) IS DISTINCT FROM lower(v_email)
    OR public.staff_role_label_v19(p_profile.role::text, p_profile.sub_role) IS DISTINCT FROM
      public.staff_role_label_v19(v_invite.invite_role::text, NULL) THEN
    RETURN false;
  END IF;
  UPDATE public.invitations SET is_used = true WHERE id = v_invite.id;
  RETURN true;
END;
$$;

CREATE FUNCTION public.guard_direct_staff_access_v19()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') OR public.internal_actor_role() = 'superadmin' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Kelola status akun staf melalui tindakan Owner.' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF public.accept_legacy_staff_profile_v19(NEW) THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'Pendaftaran profil memerlukan undangan atau pendaftaran tenant yang valid.' USING ERRCODE = '42501';
  END IF;
  IF auth.uid() IS DISTINCT FROM OLD.id OR NOT public.staff_account_is_available_v19() OR
    ROW(NEW.id, NEW.tenant_id, NEW.role, NEW.sub_role, NEW.is_active, NEW.email) IS DISTINCT FROM
    ROW(OLD.id, OLD.tenant_id, OLD.role, OLD.sub_role, OLD.is_active, OLD.email) OR
    (NEW.branch_id IS DISTINCT FROM OLD.branch_id AND
      (OLD.branch_id IS NOT NULL OR NOT public.accept_legacy_staff_profile_v19(NEW))) THEN
    RAISE EXCEPTION 'Kelola akses staf melalui tindakan Owner.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER guard_direct_staff_access_v19 BEFORE INSERT OR UPDATE OR DELETE ON public.users
FOR EACH ROW EXECUTE FUNCTION public.guard_direct_staff_access_v19();

CREATE FUNCTION public.guard_legacy_invitation_scope_v19()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_actor_role text := public.internal_actor_role();
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') OR TG_OP = 'UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN RETURN NEW; END IF;
  IF TG_OP <> 'INSERT' OR auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Perubahan undangan lama ditolak.' USING ERRCODE = '42501';
  END IF;
  IF (v_actor_role = 'superadmin' OR (NEW.tenant_id = public.bv2_auth_tenant_id() AND
    (v_actor_role = 'owner' AND NEW.invite_role::text IN ('Head Bar', 'Bar', 'Central', 'Purchasing') OR
      v_actor_role = 'head_bar' AND NEW.invite_role::text = 'Bar' AND NEW.branch_id = public.bv2_auth_branch_id()))) IS NOT TRUE THEN
    RAISE EXCEPTION 'Pembuatan undangan lama di luar kewenangan.' USING ERRCODE = '42501';
  END IF;
  NEW.created_by := auth.uid();
  RETURN NEW;
END;
$$;

CREATE TRIGGER guard_legacy_invitation_scope_v19 BEFORE INSERT OR UPDATE ON public.invitations
FOR EACH ROW EXECUTE FUNCTION public.guard_legacy_invitation_scope_v19();

REVOKE ALL ON FUNCTION public.staff_role_label_v19(text, text), public.managed_staff_owner_tenant_v19(),
  public.validate_staff_assignment_v19(uuid, uuid, text), public.redeem_managed_staff_invite_v19(),
  public.managed_staff_profile_v19(public.users), public.guard_direct_staff_access_v19(),
  public.accept_legacy_staff_profile_v19(public.users), public.guard_legacy_invitation_scope_v19(),
  public.resolve_legacy_staff_invite_v19(uuid),
  public.assert_staff_account_active_v19(), public.staff_account_is_available_v19(),
  public.list_managed_staff_v19(), public.list_managed_staff_invites_v19(),
  public.create_managed_staff_invite_v19(text, text, uuid), public.update_managed_staff_v19(uuid, text, uuid, boolean),
  public.inspect_managed_staff_invite_v19(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_managed_staff_v19(), public.list_managed_staff_invites_v19(),
  public.create_managed_staff_invite_v19(text, text, uuid), public.update_managed_staff_v19(uuid, text, uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.assert_staff_account_active_v19(), public.staff_account_is_available_v19() TO authenticated, anon, service_role;
GRANT EXECUTE ON FUNCTION public.accept_legacy_staff_profile_v19(public.users) TO authenticated;
GRANT EXECUTE ON FUNCTION public.inspect_managed_staff_invite_v19(uuid) TO anon, authenticated;

NOTIFY pgrst, 'reload config';
NOTIFY pgrst, 'reload schema';
COMMIT;
