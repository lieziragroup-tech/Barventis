-- Pakai: psql -v expect=terbuka|tertutup. Gagal (exit bukan nol) bila kenyataan tidak sesuai.
\set ON_ERROR_STOP on
SELECT set_config('bv.expect', :'expect', false) \g /dev/null
DO $check$
DECLARE
  open_state boolean := current_setting('bv.expect') = 'terbuka';
  targets constant text[] := ARRAY['register_new_tenant_with_profile', 'approve_stock_opname', 'atomic_record_purchase', 'atomic_record_olah_bahan'];
  owner_b constant uuid := 'b0000000-0000-0000-0000-000000000001';
  tenant_a constant uuid := 'aaaaaaaa-0000-0000-0000-000000000000';
  failures text[] := '{}';
  seen int := 0;
  f record;
  got text;
BEGIN
  FOR f IN SELECT p.oid, p.proname, p.proacl, p.proowner FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public' AND p.proname = ANY (targets) LOOP
    seen := seen + 1;
    IF has_function_privilege('authenticated', f.oid, 'EXECUTE') <> open_state THEN
      failures := failures || format('%s: hak authenticated', f.proname); END IF;
    IF has_function_privilege('anon', f.oid, 'EXECUTE') <> (open_state AND f.proname = 'register_new_tenant_with_profile') THEN
      failures := failures || format('%s: hak anon', f.proname); END IF;
    IF NOT has_function_privilege('service_role', f.oid, 'EXECUTE') THEN
      failures := failures || format('%s: service_role hilang', f.proname); END IF;
    IF EXISTS (SELECT 1 FROM aclexplode(coalesce(f.proacl, acldefault('f', f.proowner))) a WHERE a.grantee = 0) THEN
      failures := failures || format('%s: terbuka untuk PUBLIC', f.proname); END IF;
  END LOOP;
  IF seen <> 4 THEN failures := failures || format('jumlah fungsi %s, bukan 4', seen); END IF;
  IF NOT has_function_privilege('authenticated', 'public.complete_opname_atomic(bigint)', 'EXECUTE') THEN
    failures := failures || 'fungsi yang dipakai aplikasi ikut tertutup'::text; END IF;

  -- D2: Owner perusahaan B meminta "pendaftaran" memakai nama perusahaan A.
  BEGIN
    PERFORM set_config('test.uid', owner_b::text, true);
    SET LOCAL ROLE authenticated;
    PERFORM public.register_new_tenant_with_profile('resto-a', 'Resto A', 'Penyusup');
    RESET ROLE;
    SELECT CASE WHEN tenant_id = tenant_a AND role = 'Admin / Owner' THEN 'pindah' ELSE 'tetap' END INTO got FROM public.users WHERE id = owner_b;
    RAISE EXCEPTION USING ERRCODE = 'P0099';
  EXCEPTION
    WHEN insufficient_privilege THEN got := 'ditolak';
    WHEN SQLSTATE 'P0099' THEN NULL;
  END;
  IF got <> (CASE WHEN open_state THEN 'pindah' ELSE 'ditolak' END) THEN failures := failures || format('D2: %s', got); END IF;

  -- D4: Owner perusahaan B menyetujui opname milik perusahaan A.
  BEGIN
    PERFORM set_config('test.uid', owner_b::text, true);
    SET LOCAL ROLE authenticated;
    PERFORM public.approve_stock_opname(1, owner_b);
    RESET ROLE;
    SELECT status::text INTO got FROM public.stock_opnames WHERE id = 1;
    RAISE EXCEPTION USING ERRCODE = 'P0099';
  EXCEPTION
    WHEN insufficient_privilege THEN got := 'ditolak';
    WHEN SQLSTATE 'P0099' THEN NULL;
  END;
  IF got <> (CASE WHEN open_state THEN 'APPROVED' ELSE 'ditolak' END) THEN failures := failures || format('D4: %s', got); END IF;

  IF cardinality(failures) > 0 THEN
    RAISE EXCEPTION 'GAGAL (diharapkan %): %', current_setting('bv.expect'), array_to_string(failures, '; ');
  END IF;
  RAISE NOTICE 'OK: %', CASE WHEN open_state THEN 'terbuka, D2 dan D4 bisa direproduksi' ELSE 'tertutup, D2 dan D4 ditolak' END;
END
$check$;
