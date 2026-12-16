-- Read-only. Run on Barventis staging after the Owner account migration.
WITH rpc_targets(signature, expected_anon) AS (
  VALUES ('public.list_managed_staff_v19()', false),
         ('public.list_managed_staff_invites_v19()', false),
         ('public.create_managed_staff_invite_v19(text,text,uuid)', false),
         ('public.update_managed_staff_v19(uuid,text,uuid,boolean)', false),
         ('public.inspect_managed_staff_invite_v19(uuid)', true)
),
identified AS (
  SELECT signature, expected_anon, to_regprocedure(signature) AS oid
  FROM rpc_targets
)
SELECT signature AS pemeriksaan,
  oid IS NOT NULL
    AND coalesce(has_function_privilege('authenticated', oid, 'EXECUTE'), false)
    AND coalesce(has_function_privilege('anon', oid, 'EXECUTE'), false) = expected_anon AS lulus, true AS wajib
FROM identified
UNION ALL
SELECT 'status akun', EXISTS (
  SELECT 1 FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'is_active'
), true
UNION ALL
SELECT 'undangan dengan RLS', EXISTS (
  SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.managed_staff_invitations') AND c.relrowsecurity
), true
UNION ALL
SELECT 'gate akun aktif pada PostgREST', EXISTS (
  SELECT 1
  FROM pg_db_role_setting s JOIN pg_roles r ON r.oid = s.setrole
  WHERE r.rolname = 'authenticator'
    AND s.setdatabase IN (0, (SELECT oid FROM pg_database WHERE datname = current_database()))
    AND 'pgrst.db_pre_request=public.staff_account_pre_request_v19' = ANY(s.setconfig)
), true
UNION ALL
SELECT 'perlindungan Storage', EXISTS (
  SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
    AND policyname = 'active_staff_storage_v19' AND permissive = 'RESTRICTIVE'
    AND cmd = 'ALL' AND roles = ARRAY['authenticated']::name[]
    AND qual LIKE '%staff_account_is_available_v19%'
    AND with_check LIKE '%staff_account_is_available_v19%'
), true
ORDER BY 3 DESC, 1;
