-- After 20261214010400, run only with permission to manage policies on storage.objects.
DO $staff_storage$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname = 'active_staff_storage_v19'
  ) THEN
    CREATE POLICY active_staff_storage_v19 ON storage.objects
      AS RESTRICTIVE FOR ALL TO authenticated
      USING ((SELECT public.staff_account_is_available_v19()))
      WITH CHECK ((SELECT public.staff_account_is_available_v19()));
  END IF;
END
$staff_storage$;
