-- TP-3 skenario 03: status langganan (GRACE tidak menolak, SUSPENDED menolak), gerbang fitur, saklar lewat RPC, kontrak error,
-- urutan trigger, dan hak akses (CX-PLAN-09, 10, 11, 19).

-- S. Status efektif: batas hari tenggang tepat; SUSPENDED menolak SEMUA pembuatan baru pada kelima sumber.
DO $t$
DECLARE today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  act uuid; g7 uuid; g8 uuid; tr uuid; trx uuid; sus uuid; sus_unl uuid; x text; res text; ins text;
BEGIN
  PERFORM testh.saklar(false);
  act := testh.mk('RESTO', 'ACTIVE', '{}', today);
  g7 := testh.mk('RESTO', 'ACTIVE', '{}', today - 7);
  g8 := testh.mk('RESTO', 'ACTIVE', '{}', today - 8);
  tr := testh.mk('RESTO', 'TRIAL', '{}', NULL, now() + interval '1 hour');
  trx := testh.mk('RESTO', 'TRIAL', '{}', NULL, now() - interval '1 second');
  sus := testh.mk('RESTO', 'ACTIVE', '{}', NULL, NULL, 'suspended');
  sus_unl := testh.mk('CUSTOM', 'ACTIVE', '{}', NULL, NULL, 'suspended');
  PERFORM testh.saklar(true);
  PERFORM testh.expect('S0 status efektif: hari terakhir ACTIVE, hari tenggang ke-7 GRACE, ke-8 SUSPENDED',
    public.bv2_tenant_effective_state(act) = 'ACTIVE' AND public.bv2_tenant_effective_state(g7) = 'GRACE' AND public.bv2_tenant_effective_state(g8) = 'SUSPENDED'
    AND public.bv2_tenant_effective_state(tr) = 'TRIAL' AND public.bv2_tenant_effective_state(trx) = 'SUSPENDED' AND public.bv2_tenant_effective_state(sus) = 'SUSPENDED');

  FOREACH res IN ARRAY ARRAY['branches', 'users', 'recipes', 'materials', 'pos_orders'] LOOP
    ins := CASE res
      WHEN 'branches' THEN 'INSERT INTO public.branches (tenant_id, code, name) VALUES (%L, ''S'', ''S'')'
      WHEN 'users' THEN 'INSERT INTO public.users (id, tenant_id, role) VALUES (gen_random_uuid(), %L, ''Bar'')'
      WHEN 'recipes' THEN 'INSERT INTO public.recipes (tenant_id, menu_name) VALUES (%L, ''S'')'
      WHEN 'materials' THEN 'INSERT INTO public.materials (tenant_id, branch_id, name) VALUES (%L, gen_random_uuid(), ''S'')'
      ELSE 'INSERT INTO public.pos_orders (tenant_id) VALUES (%L)' END;
    x := testh.try(format(ins, act));
    PERFORM testh.expect('S1.' || res || ' ACTIVE lolos (' || x || ')', x = 'OK');
    x := testh.try(format(ins, g7));
    PERFORM testh.expect('S2.' || res || ' GRACE tidak menolak apa pun (' || x || ')', x = 'OK');
    x := testh.try(format(ins, tr));
    PERFORM testh.expect('S3.' || res || ' TRIAL aktif lolos (' || x || ')', x = 'OK');
    x := testh.try(format(ins, g8));
    PERFORM testh.expect('S4.' || res || ' lewat masa tenggang: PLAN_SUSPENDED (' || x || ')', x = 'ERR:53400:PLAN_SUSPENDED');
    x := testh.try(format(ins, trx));
    PERFORM testh.expect('S5.' || res || ' uji coba berakhir: PLAN_SUSPENDED (' || x || ')', x = 'ERR:53400:PLAN_SUSPENDED');
    x := testh.try(format(ins, sus));
    PERFORM testh.expect('S6.' || res || ' tenant suspended manual: PLAN_SUSPENDED (' || x || ')', x = 'ERR:53400:PLAN_SUSPENDED');
    x := testh.try(format(ins, sus_unl));
    PERFORM testh.expect('S7.' || res || ' CUSTOM tanpa batas tetap ditolak bila SUSPENDED (' || x || ')', x = 'ERR:53400:PLAN_SUSPENDED');
  END LOOP;

  -- Nama yang sudah aktif (tidak menambah hitungan) tetap ditolak pada tenant SUSPENDED: status diperiksa sebelum hitungan.
  PERFORM testh.saklar(false);
  INSERT INTO public.materials (tenant_id, branch_id, name) VALUES (g8, gen_random_uuid(), 'Gula');
  PERFORM testh.saklar(true);
  x := testh.try(format($f$INSERT INTO public.materials (tenant_id, branch_id, name) VALUES (%L, gen_random_uuid(), ' GULA ')$f$, g8));
  PERFORM testh.expect('S8 nama yang sudah dihitung pun ditolak pada tenant SUSPENDED (' || x || ')', x = 'ERR:53400:PLAN_SUSPENDED');
  x := testh.try(format($f$UPDATE public.branches SET name = 'Ganti' WHERE tenant_id = %L$f$, g8));
  PERFORM testh.expect('S9 mengedit data yang ada pada tenant SUSPENDED tidak ditolak oleh trigger (' || x || ')', x = 'OK');
  PERFORM testh.saklar(false);
  x := testh.try(format($f$INSERT INTO public.branches (tenant_id, code, name) VALUES (%L, 'OFF', 'Saklar mati')$f$, g8));
  PERFORM testh.expect('S10 saklar mati: SUSPENDED pun tidak menolak (' || x || ')', x = 'OK');
END $t$;

-- P. Gerbang fitur Central dan PO.
DO $t$
DECLARE u uuid; r uuid; c uuid; cf uuid; cm uuid; nu uuid; sus uuid; x text;
BEGIN
  PERFORM testh.saklar(false);
  u := testh.mk('UMKM'); r := testh.mk('RESTO'); nu := testh.mk(NULL);
  c := testh.mk('CUSTOM');
  cf := testh.mk('CUSTOM', 'ACTIVE', '{"features": {"central_ibt": false, "po_flow": true}}'::jsonb);
  cm := testh.mk('CUSTOM', 'ACTIVE', '{"features": {"central_ibt": true}}'::jsonb);
  sus := testh.mk('RESTO', 'ACTIVE', '{}', NULL, NULL, 'suspended');
  PERFORM testh.saklar(true);
  x := testh.try(format($f$INSERT INTO public.inter_branch_transfers (tenant_id) VALUES (%L)$f$, u));
  PERFORM testh.expect('P1 UMKM tidak dapat membuat transfer Central (' || x || ')', x = 'ERR:53400:PLAN_FEATURE|central_ibt');
  x := testh.try(format($f$INSERT INTO public.invoices (tenant_id) VALUES (%L)$f$, u));
  PERFORM testh.expect('P2 UMKM tidak dapat membuat PO (' || x || ')', x = 'ERR:53400:PLAN_FEATURE|po_flow');
  PERFORM testh.expect('P3 baris yang ditolak tidak tertulis', testh.cnt('inter_branch_transfers', u) = 0 AND testh.cnt('invoices', u) = 0);
  x := testh.try(format($f$INSERT INTO public.inter_branch_transfers (tenant_id) VALUES (%L)$f$, r)) || '/' || testh.try(format($f$INSERT INTO public.invoices (tenant_id) VALUES (%L)$f$, r));
  PERFORM testh.expect('P4 RESTO dapat membuat transfer dan PO (' || x || ')', x = 'OK/OK');
  x := testh.try(format($f$INSERT INTO public.inter_branch_transfers (tenant_id) VALUES (%L)$f$, c)) || '/' || testh.try(format($f$INSERT INTO public.invoices (tenant_id) VALUES (%L)$f$, c));
  PERFORM testh.expect('P5 CUSTOM dapat keduanya (' || x || ')', x = 'OK/OK');
  x := testh.try(format($f$INSERT INTO public.inter_branch_transfers (tenant_id) VALUES (%L)$f$, cf)) || '/' || testh.try(format($f$INSERT INTO public.invoices (tenant_id) VALUES (%L)$f$, cf));
  PERFORM testh.expect('P6 override fitur per kunci: Central mati, PO hidup (' || x || ')', x = 'ERR:53400:PLAN_FEATURE|central_ibt/OK');
  x := testh.try(format($f$INSERT INTO public.inter_branch_transfers (tenant_id) VALUES (%L)$f$, cm)) || '/' || testh.try(format($f$INSERT INTO public.invoices (tenant_id) VALUES (%L)$f$, cm));
  PERFORM testh.expect('P7 kunci fitur yang hilang ditolak (gagal tertutup) (' || x || ')', x = 'OK/ERR:53400:PLAN_FEATURE|po_flow');
  x := testh.try(format($f$INSERT INTO public.inter_branch_transfers (tenant_id) VALUES (%L)$f$, nu)) || '/' || testh.try(format($f$INSERT INTO public.invoices (tenant_id) VALUES (%L)$f$, nu));
  PERFORM testh.expect('P8 tenant tanpa langganan: semua fitur menyala (' || x || ')', x = 'OK/OK');
  x := testh.try(format($f$INSERT INTO public.inter_branch_transfers (tenant_id) VALUES (%L)$f$, sus));
  PERFORM testh.expect('P9 status SUSPENDED didahulukan atas fitur (' || x || ')', x = 'ERR:53400:PLAN_SUSPENDED');
  PERFORM testh.saklar(false);
  x := testh.try(format($f$INSERT INTO public.inter_branch_transfers (tenant_id) VALUES (%L)$f$, u)) || '/' || testh.try(format($f$INSERT INTO public.invoices (tenant_id) VALUES (%L)$f$, u));
  PERFORM testh.expect('P10 saklar mati: UMKM dapat membuat transfer dan PO (' || x || ')', x = 'OK/OK');
END $t$;

-- K. Saklar lewat RPC Super Admin yang sebenarnya (CX-PLAN-19) dan kontrak pesan.
DO $t$
DECLARE sa uuid := 'bbbbbbbb-0000-0000-0000-000000000099'; u uuid; x text; r text; n0 bigint;
BEGIN
  PERFORM testh.saklar(false);
  u := testh.mk('UMKM');
  PERFORM testh.branches(u, 1);
  SELECT count(*) INTO n0 FROM public.plan_setting_changes;

  x := testh.try(format($f$INSERT INTO public.branches (tenant_id, code, name) VALUES (%L, 'K1', 'K')$f$, u));
  PERFORM testh.expect('K1 saklar false: tidak ada penolakan (' || x || ')', x = 'OK');
  r := testh.call_as('authenticated', sa, $f$public.set_plan_setting_v1('enforcement_enabled', 'true'::jsonb)$f$);
  PERFORM testh.expect('K2 Super Admin menyalakan saklar (' || r || ')', r LIKE '%"new_value": true%');
  x := testh.try(format($f$INSERT INTO public.branches (tenant_id, code, name) VALUES (%L, 'K2', 'K')$f$, u));
  PERFORM testh.expect('K3 saklar true: penolakan kembali (' || x || ')', x LIKE 'ERR:53400:PLAN_LIMIT|branches|1|%');
  r := testh.call_as('authenticated', sa, $f$public.set_plan_setting_v1('enforcement_enabled', 'false'::jsonb)$f$);
  x := testh.try(format($f$INSERT INTO public.branches (tenant_id, code, name) VALUES (%L, 'K3', 'K')$f$, u));
  PERFORM testh.expect('K4 saklar dimatikan lagi: lolos kembali (' || x || ')', x = 'OK');
  r := testh.call_as('authenticated', sa, $f$public.set_plan_setting_v1('enforcement_enabled', 'true'::jsonb)$f$);
  x := testh.try(format($f$INSERT INTO public.branches (tenant_id, code, name) VALUES (%L, 'K4', 'K')$f$, u));
  PERFORM testh.expect('K5 dinyalakan sekali lagi: ditolak (' || x || ')', x LIKE 'ERR:53400:PLAN_LIMIT|branches|1|%');
  PERFORM testh.expect('K6 setiap perubahan saklar meninggalkan jejak (3 baris baru)', (SELECT count(*) FROM public.plan_setting_changes) = n0 + 3);
  r := testh.call_as('authenticated', 'bbbbbbbb-0000-0000-0000-000000000001', $f$public.set_plan_setting_v1('enforcement_enabled', 'false'::jsonb)$f$);
  PERFORM testh.expect('K7 Owner tenant tidak dapat mematikan saklar (' || r || ')', r = 'ERR:42501');
  PERFORM testh.expect('K8 saklar tetap true setelah percobaan Owner', public.bv2_plan_enforcement_enabled());
  PERFORM testh.saklar(false);
END $t$;

-- C. Kontrak pesan: semua penolakan berkode 53400 dengan pola pesan yang diurai klien.
DO $t$
DECLARE u uuid; x1 text; x2 text; x3 text;
BEGIN
  PERFORM testh.saklar(false);
  u := testh.mk('UMKM');
  PERFORM testh.branches(u, 1);
  PERFORM testh.saklar(true);
  x1 := testh.try(format($f$INSERT INTO public.branches (tenant_id, code, name) VALUES (%L, 'Q', 'Q')$f$, u));
  x2 := testh.try(format($f$INSERT INTO public.invoices (tenant_id) VALUES (%L)$f$, u));
  x3 := testh.try(format($f$INSERT INTO public.branches (tenant_id, code, name) VALUES (%L, 'Q', 'Q')$f$, testh.mk('RESTO', 'ACTIVE', '{}', NULL, NULL, 'suspended')));
  PERFORM testh.expect('C1 format PLAN_LIMIT|sumber|batas|saat_ini (' || x1 || ')', x1 ~ '^ERR:53400:PLAN_LIMIT\|[a-z_]+\|[0-9]+\|[0-9]+$');
  PERFORM testh.expect('C2 format PLAN_FEATURE|fitur (' || x2 || ')', x2 ~ '^ERR:53400:PLAN_FEATURE\|[a-z_]+$');
  PERFORM testh.expect('C3 format PLAN_SUSPENDED (' || x3 || ')', x3 = 'ERR:53400:PLAN_SUSPENDED');
  PERFORM testh.saklar(false);
END $t$;

-- T. Bentuk objek: trigger, urutan terhadap trigger lama, hak akses fungsi internal.
DO $t$
DECLARE r record; n int; u uuid; x text; first_trg text;
BEGIN
  SELECT count(*) INTO n FROM pg_trigger WHERE (tgname LIKE 'bv2\_plan\_limit\_%' OR tgname LIKE 'bv2\_plan\_feature\_%') AND NOT tgisinternal;
  PERFORM testh.expect('T1 tujuh trigger penegakan terpasang', n = 7);
  PERFORM testh.expect('T2 trigger batas: BEFORE ROW pada cabang, akun, resep, bahan (INSERT atau UPDATE OF kolom aktif) dan order (INSERT)',
    (SELECT count(*) FROM pg_trigger WHERE tgname = 'bv2_plan_limit_branches_trg' AND pg_get_triggerdef(oid) ~ 'BEFORE INSERT OR UPDATE OF is_active ON public.branches FOR EACH ROW') = 1
    AND (SELECT count(*) FROM pg_trigger WHERE tgname = 'bv2_plan_limit_users_trg' AND pg_get_triggerdef(oid) ~ 'BEFORE INSERT OR UPDATE OF is_active ON public.users FOR EACH ROW') = 1
    AND (SELECT count(*) FROM pg_trigger WHERE tgname = 'bv2_plan_limit_recipes_trg' AND pg_get_triggerdef(oid) ~ 'BEFORE INSERT OR UPDATE OF deleted_at ON public.recipes FOR EACH ROW') = 1
    AND (SELECT count(*) FROM pg_trigger WHERE tgname = 'bv2_plan_limit_materials_trg' AND pg_get_triggerdef(oid) ~ 'BEFORE INSERT OR UPDATE OF is_active ON public.materials FOR EACH ROW') = 1
    AND (SELECT count(*) FROM pg_trigger WHERE tgname = 'bv2_plan_limit_pos_orders_trg' AND pg_get_triggerdef(oid) ~ 'BEFORE INSERT ON public.pos_orders FOR EACH ROW') = 1);
  PERFORM testh.expect('T3 trigger fitur: BEFORE INSERT pada transfer dan PO',
    (SELECT count(*) FROM pg_trigger WHERE tgname = 'bv2_plan_feature_central_ibt_trg' AND pg_get_triggerdef(oid) ~ 'BEFORE INSERT ON public.inter_branch_transfers FOR EACH ROW') = 1
    AND (SELECT count(*) FROM pg_trigger WHERE tgname = 'bv2_plan_feature_po_flow_trg' AND pg_get_triggerdef(oid) ~ 'BEFORE INSERT ON public.invoices FOR EACH ROW') = 1);

  FOR r IN SELECT p.oid, p.proname, p.prosecdef, p.proconfig, p.proacl FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
    AND p.proname IN ('bv2_assert_plan_limit', 'bv2_assert_plan_feature', 'bv2_plan_limit_trg', 'bv2_plan_feature_trg') LOOP
    PERFORM testh.expect('T4.' || r.proname || ' SECURITY DEFINER dengan search_path tetap', r.prosecdef AND r.proconfig::text LIKE '%search_path=public, pg_temp%');
    PERFORM testh.expect('T5.' || r.proname || ' tidak dapat dieksekusi anon, authenticated, atau PUBLIC',
      NOT has_function_privilege('anon', r.oid, 'EXECUTE') AND NOT has_function_privilege('authenticated', r.oid, 'EXECUTE')
      AND NOT EXISTS (SELECT 1 FROM aclexplode(COALESCE(r.proacl, acldefault('f', (SELECT proowner FROM pg_proc WHERE oid = r.oid)))) a WHERE a.grantee = 0));
  END LOOP;
  x := testh.call_as('authenticated', 'bbbbbbbb-0000-0000-0000-000000000099', $f$public.bv2_assert_plan_limit(NULL, 'branches')$f$);
  PERFORM testh.expect('T6 klien tidak dapat memanggil fungsi penegak langsung (' || x || ')', x = 'ERR:42501');

  -- Urutan: trigger plan (bv2_plan_*) berjalan sebelum trigger lama dan menghentikan penulisan yang ditolak.
  PERFORM testh.saklar(false);
  u := testh.mk('UMKM');
  PERFORM testh.branches(u, 1);
  PERFORM testh.users_n(u, 3);
  PERFORM testh.saklar(true);
  TRUNCATE testh.fire_log;
  x := testh.try(format($f$INSERT INTO public.users (id, tenant_id, role) VALUES (gen_random_uuid(), %L, 'Bar')$f$, u));
  PERFORM testh.expect('T7 akun ditolak plan sebelum trigger akses staf lama berjalan (' || x || ')', x LIKE 'ERR:53400:%' AND NOT EXISTS (SELECT 1 FROM testh.fire_log));
  x := testh.try(format($f$INSERT INTO public.inter_branch_transfers (tenant_id) VALUES (%L)$f$, u));
  PERFORM testh.expect('T8 transfer ditolak plan sebelum bv2_transfer_guard berjalan (' || x || ')', x LIKE 'ERR:53400:%' AND NOT EXISTS (SELECT 1 FROM testh.fire_log));
  x := testh.try(format($f$INSERT INTO public.materials (tenant_id, branch_id, name) VALUES (%L, gen_random_uuid(), 'A')$f$, u));
  PERFORM testh.expect('T9 bahan lolos plan lalu trigger lama berjalan (' || x || ')', x = 'OK' AND (SELECT count(*) FROM testh.fire_log WHERE trg = 'materials.trg_bv2_enforce_branch_integrity') = 1);
  PERFORM testh.saklar(false);
END $t$;
