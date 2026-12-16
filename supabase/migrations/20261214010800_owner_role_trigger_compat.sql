-- Align the hosted legacy users trigger with the managed-staff authorization rules.
BEGIN;

CREATE OR REPLACE FUNCTION public.enforce_role_change_authority()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_role text;
BEGIN
  IF NEW.role IS NOT DISTINCT FROM OLD.role OR auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  v_actor_role := public.internal_actor_role();
  IF v_actor_role = 'superadmin' THEN
    RETURN NEW;
  END IF;

  IF v_actor_role = 'owner'
    AND OLD.tenant_id = public.bv2_auth_tenant_id()
    AND NEW.tenant_id = OLD.tenant_id
    AND public.staff_role_label_v19(OLD.role::text, OLD.sub_role) IS NOT NULL
    AND public.staff_role_label_v19(NEW.role::text, NEW.sub_role) IS NOT NULL THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Perubahan role hanya untuk Owner aktif pada akun operasional tenant sendiri atau Super Admin.'
    USING ERRCODE = '42501';
END;
$function$;

REVOKE ALL ON FUNCTION public.enforce_role_change_authority() FROM PUBLIC, anon, authenticated;
COMMIT;
