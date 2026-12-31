-- Skenario TP-2, bagian 3: set_limit_overrides_v1 (kriteria 4), set_plan_setting_v1, kontrak audit, entitlement, hapus tenant.

-- E. Override batas ----------------------------------------------------------------------------------------------------------------
DO $$
DECLARE
  t1 constant text := 'aaaaaaaa-0000-0000-0000-000000000001';
  t2 constant text := 'aaaaaaaa-0000-0000-0000-000000000002';
  t4 constant text := 'aaaaaaaa-0000-0000-0000-000000000004';
  t5 constant text := 'aaaaaaaa-0000-0000-0000-000000000005';
  owner1 constant uuid := 'bbbbbbbb-0000-0000-0000-000000000001';
  sa constant uuid := 'bbbbbbbb-0000-0000-0000-000000000099';
  r jsonb; n bigint; e jsonb; bad text; h text;
BEGIN
  -- E1 paket selain CUSTOM ditolak (kriteria 4) tanpa mengubah apa pun.
  n := testh.audit_n();
  h := (SELECT md5(limit_overrides::text) FROM public.tenant_subscriptions WHERE tenant_id = t2::uuid);
  PERFORM testh.expect('E1a RESTO ditolak 22023', testh.sa_err(format($q$public.set_limit_overrides_v1('%s','{"max_branches":9}'::jsonb)$q$, t2)) = 'ERR:22023');
  PERFORM testh.rpc(format($q$public.set_tenant_plan_v1('%s','UMKM','ACTIVE')$q$, t1));
  PERFORM testh.expect('E1b UMKM ditolak 22023', testh.sa_err(format($q$public.set_limit_overrides_v1('%s','{"max_branches":9}'::jsonb)$q$, t1)) = 'ERR:22023');
  PERFORM testh.rpc(format($q$public.set_tenant_plan_v1('%s','CUSTOM','ACTIVE')$q$, t1));
  PERFORM testh.expect('E1c penolakan tidak mengubah override dan hanya set_tenant_plan yang menambah audit (2)',
    h = (SELECT md5(limit_overrides::text) FROM public.tenant_subscriptions WHERE tenant_id = t2::uuid) AND testh.audit_n() = n + 2);

  -- E2 override lengkap pada CUSTOM: batas, null (tanpa batas), buffer, dan fitur.
  n := testh.audit_n();
  r := testh.rpc(format($q$public.set_limit_overrides_v1('%s','{"max_branches":5,"max_recipes":null,"pos_soft_buffer_pct":20,"features":{"central_ibt":true,"po_flow":false}}'::jsonb)$q$, t4));
  e := (SELECT limit_overrides FROM public.tenant_subscriptions WHERE tenant_id = t4::uuid);
  PERFORM testh.expect('E2a override tersimpan apa adanya', e = '{"max_branches":5,"max_recipes":null,"pos_soft_buffer_pct":20,"features":{"central_ibt":true,"po_flow":false}}'::jsonb
    AND r -> 'limit_overrides' = e);
  PERFORM testh.expect('E2b batas efektif menimpa paket; kunci tak di-override mengikuti CUSTOM (tanpa batas)',
    (public.bv2_tenant_limits(t4::uuid) ->> 'max_branches') = '5' AND public.bv2_tenant_limits(t4::uuid) -> 'max_recipes' = 'null'::jsonb
    AND (public.bv2_tenant_limits(t4::uuid) ->> 'pos_soft_buffer_pct') = '20' AND public.bv2_tenant_limits(t4::uuid) -> 'max_active_users' = 'null'::jsonb
    AND public.bv2_tenant_limits(t4::uuid) #>> '{features,po_flow}' = 'false' AND public.bv2_tenant_limits(t4::uuid) #>> '{features,central_ibt}' = 'true'
    AND r -> 'limits' = public.bv2_tenant_limits(t4::uuid));
  PERFORM testh.expect('E2c tepat satu baris audit SET_LIMIT_OVERRIDES dengan sebelum dan sesudah',
    testh.audit_n() = n + 1 AND (SELECT count(*) FROM public.audit_logs WHERE action = 'SET_LIMIT_OVERRIDES' AND tenant_id = t4::uuid AND user_id = sa
      AND details -> 'before' = '{}'::jsonb AND details -> 'after' = e) = 1);

  -- E3 angka dinormalkan menjadi bilangan bulat kanonik, sehingga jalur ->> lalu ::bigint di get_my_entitlements_v1 aman.
  PERFORM testh.rpc(format($q$public.set_limit_overrides_v1('%s','{"max_branches":2.0,"max_active_users":1e1}'::jsonb)$q$, t1));
  e := (SELECT limit_overrides FROM public.tenant_subscriptions WHERE tenant_id = t1::uuid);
  PERFORM testh.expect('E3a 2.0 disimpan 2 dan 1e1 disimpan 10', (e -> 'max_branches')::text = '2' AND (e -> 'max_active_users')::text = '10');
  r := testh.call_as('authenticated', owner1, 'public.get_my_entitlements_v1()')::jsonb;
  PERFORM testh.expect('E3b Owner membaca entitlement tanpa galat: cabang 2 dari batas 2 tidak melebihi',
    r #>> '{limits,max_branches}' = '2' AND r #>> '{usage,branches}' = '2' AND r -> 'over_limit' = '[]'::jsonb);
  PERFORM testh.rpc(format($q$public.set_limit_overrides_v1('%s','{"max_branches":1}'::jsonb)$q$, t1));
  r := testh.call_as('authenticated', owner1, 'public.get_my_entitlements_v1()')::jsonb;
  PERFORM testh.expect('E3c batas 1 dengan 2 cabang aktif: over_limit memuat cabang (limit 1, current 2)',
    r -> 'over_limit' = '[{"resource":"branches","limit":1,"current":2}]'::jsonb);

  -- E4 masukan tidak sah: tepat 22023 dan override tersimpan tidak berubah.
  h := (SELECT md5(limit_overrides::text) FROM public.tenant_subscriptions WHERE tenant_id = t1::uuid);
  n := testh.audit_n();
  FOREACH bad IN ARRAY ARRAY[
    $j$'{"max_branches":-1}'::jsonb$j$, $j$'{"max_branches":1.5}'::jsonb$j$, $j$'{"max_branches":"7"}'::jsonb$j$, $j$'{"max_branches":1000001}'::jsonb$j$,
    $j$'{"max_branches":true}'::jsonb$j$, $j$'{"bogus":1}'::jsonb$j$, $j$'{"features":{"po_flow":true}}'::jsonb$j$,
    $j$'{"features":{"central_ibt":true,"po_flow":"yes"}}'::jsonb$j$, $j$'{"features":{"central_ibt":true,"po_flow":true,"x":1}}'::jsonb$j$,
    $j$'{"features":[]}'::jsonb$j$, $j$'{"pos_soft_buffer_pct":101}'::jsonb$j$, $j$'{"pos_soft_buffer_pct":null}'::jsonb$j$,
    $j$'{"pos_soft_buffer_pct":10.5}'::jsonb$j$, $j$'[]'::jsonb$j$, $j$'"x"'::jsonb$j$, $j$NULL::jsonb$j$] LOOP
    PERFORM testh.expect('E4 ditolak 22023: ' || bad, testh.sa_err(format('public.set_limit_overrides_v1(%L, %s)', t1, bad)) = 'ERR:22023');
  END LOOP;
  PERFORM testh.expect('E4z penolakan tidak mengubah override dan tidak menulis audit',
    h = (SELECT md5(limit_overrides::text) FROM public.tenant_subscriptions WHERE tenant_id = t1::uuid) AND testh.audit_n() = n);

  -- E5 semantik ganti-seluruhnya: kunci yang tidak disebut hilang; '{}' mengosongkan.
  PERFORM testh.rpc(format($q$public.set_limit_overrides_v1('%s','{"max_branches":5}'::jsonb)$q$, t1));
  PERFORM testh.rpc(format($q$public.set_limit_overrides_v1('%s','{"max_recipes":7}'::jsonb)$q$, t1));
  PERFORM testh.expect('E5a hanya kunci terakhir yang tersisa', (SELECT limit_overrides FROM public.tenant_subscriptions WHERE tenant_id = t1::uuid) = '{"max_recipes":7}'::jsonb);
  PERFORM testh.rpc(format($q$public.set_limit_overrides_v1('%s','{}'::jsonb)$q$, t1));
  PERFORM testh.expect('E5b objek kosong mengosongkan', (SELECT limit_overrides FROM public.tenant_subscriptions WHERE tenant_id = t1::uuid) = '{}'::jsonb);

  -- E6 pagar tingkat tabel: override tidak sah pada paket non-CUSTOM ditolak langsung oleh CHECK.
  PERFORM testh.expect('E6a UPDATE langsung override pada RESTO ditolak CHECK 23514',
    testh.run_as('postgres', NULL, format($q$UPDATE public.tenant_subscriptions SET limit_overrides = '{"max_branches":1}' WHERE tenant_id = '%s'$q$, t2)) = 'ERR:23514');
  PERFORM testh.expect('E6b menurunkan paket langsung ke UMKM saat override ada ditolak CHECK 23514',
    testh.run_as('postgres', NULL, format($q$UPDATE public.tenant_subscriptions SET plan_code = 'UMKM' WHERE tenant_id = '%s'$q$, t4)) = 'ERR:23514');

  -- E7 tenant tidak ada dan tenant tanpa langganan.
  INSERT INTO public.tenants(id, name, company_name) VALUES ('aaaaaaaa-0000-0000-0000-000000000008', 't8', 'Tenant Delapan');
  PERFORM testh.expect('E7a tenant tidak ada P0002', testh.sa_err($q$public.set_limit_overrides_v1(gen_random_uuid(),'{}'::jsonb)$q$) = 'ERR:P0002');
  PERFORM testh.expect('E7b tenant tanpa langganan 55000', testh.sa_err($q$public.set_limit_overrides_v1('aaaaaaaa-0000-0000-0000-000000000008','{}'::jsonb)$q$) = 'ERR:55000');
  DELETE FROM public.tenants WHERE id = 'aaaaaaaa-0000-0000-0000-000000000008';
END $$;

-- F. Saklar penegakan --------------------------------------------------------------------------------------------------------------
DO $$
DECLARE
  sa constant uuid := 'bbbbbbbb-0000-0000-0000-000000000099';
  r jsonb; n bigint; v text;
BEGIN
  PERFORM testh.expect('F0 awal: saklar mati', NOT public.bv2_plan_enforcement_enabled());
  n := testh.audit_n();
  r := testh.rpc($q$public.set_plan_setting_v1('enforcement_enabled','true'::jsonb)$q$);
  PERFORM testh.expect('F1a hasil memuat nilai lama dan baru', r = '{"key":"enforcement_enabled","old_value":false,"new_value":true}'::jsonb);
  PERFORM testh.expect('F1b nilai tersimpan, pelaku dan waktu tercatat, pembaca internal ikut menyala',
    public.bv2_plan_enforcement_enabled() AND (SELECT updated_by = sa AND updated_at > now() - interval '1 minute' FROM public.plan_settings WHERE key = 'enforcement_enabled'));
  PERFORM testh.expect('F1c PL-12: saklar global tidak menulis audit_logs (tenant_id NOT NULL)', testh.audit_n() = n);
  r := testh.rpc($q$public.set_plan_setting_v1('enforcement_enabled','false'::jsonb)$q$);
  PERFORM testh.expect('F1d dimatikan kembali seketika', r = '{"key":"enforcement_enabled","old_value":true,"new_value":false}'::jsonb AND NOT public.bv2_plan_enforcement_enabled());

  v := (SELECT md5(string_agg(s::text, '|' ORDER BY key)) FROM public.plan_settings s);
  PERFORM testh.expect('F2a kunci tak dikenal', testh.sa_err($q$public.set_plan_setting_v1('lainnya','true'::jsonb)$q$) = 'ERR:22023');
  PERFORM testh.expect('F2b kunci NULL', testh.sa_err($q$public.set_plan_setting_v1(NULL,'true'::jsonb)$q$) = 'ERR:22023');
  PERFORM testh.expect('F2c nilai teks', testh.sa_err($q$public.set_plan_setting_v1('enforcement_enabled','"true"'::jsonb)$q$) = 'ERR:22023');
  PERFORM testh.expect('F2d nilai angka', testh.sa_err($q$public.set_plan_setting_v1('enforcement_enabled','1'::jsonb)$q$) = 'ERR:22023');
  PERFORM testh.expect('F2e nilai JSON null', testh.sa_err($q$public.set_plan_setting_v1('enforcement_enabled','null'::jsonb)$q$) = 'ERR:22023');
  PERFORM testh.expect('F2f nilai NULL', testh.sa_err($q$public.set_plan_setting_v1('enforcement_enabled',NULL)$q$) = 'ERR:22023');
  PERFORM testh.expect('F2g penolakan tidak mengubah apa pun dan tidak menambah baris',
    v = (SELECT md5(string_agg(s::text, '|' ORDER BY key)) FROM public.plan_settings s) AND (SELECT count(*) FROM public.plan_settings) = 1);
END $$;

-- G. Kontrak audit gabungan ---------------------------------------------------------------------------------------------------------
DO $$
DECLARE sa constant uuid := 'bbbbbbbb-0000-0000-0000-000000000099';
BEGIN
  PERFORM testh.expect('G1 setiap baris audit berasal dari Super Admin uji, bukan sistem, dengan tabel dan target terisi',
    NOT EXISTS (SELECT 1 FROM public.audit_logs WHERE user_id IS DISTINCT FROM sa OR actor_name IS DISTINCT FROM 'SA Test' OR is_system
      OR table_name IS NULL OR target_id IS NULL OR details IS NULL OR tenant_id IS NULL));
  PERFORM testh.expect('G2 hanya empat aksi RPC berbasis tenant yang pernah ditulis',
    (SELECT array_agg(DISTINCT action::text ORDER BY action::text) FROM public.audit_logs) = ARRAY['RECORD_SUBSCRIPTION_PAYMENT', 'SET_LIMIT_OVERRIDES', 'SET_TENANT_PLAN', 'VOID_SUBSCRIPTION_PAYMENT']);
  PERFORM testh.expect('G3 baris audit bersifat immutable (UPDATE dan DELETE ditolak 42501)',
    testh.run_as('postgres', NULL, $q$UPDATE public.audit_logs SET description = 'x'$q$) = 'ERR:42501'
    AND testh.run_as('postgres', NULL, $q$DELETE FROM public.audit_logs$q$) = 'ERR:42501');
END $$;

-- H. Hasil RPC terbaca oleh get_my_entitlements_v1 (TP-1) ---------------------------------------------------------------------------------
DO $$
DECLARE r jsonb; owner2 constant uuid := 'bbbbbbbb-0000-0000-0000-000000000011';
BEGIN
  r := testh.call_as('authenticated', owner2, 'public.get_my_entitlements_v1()')::jsonb;
  PERFORM testh.expect('H1 Owner t2 melihat paket RESTO, ACTIVE, akhir periode sama dengan langganan, batas cabang 3',
    r ->> 'plan_code' = 'RESTO' AND r ->> 'state' = 'ACTIVE' AND (r ->> 'period_end')::date = (SELECT period_end FROM public.tenant_subscriptions WHERE tenant_id = 'aaaaaaaa-0000-0000-0000-000000000002')
    AND r #>> '{limits,max_branches}' = '3' AND (r ->> 'days_left')::int = (r ->> 'period_end')::date - testh.today());
END $$;

-- I. Jalur hapus tenant (PL-11): langganan dan pembayaran ikut hilang; baris audit tetap ada --------------------------------------------------
DO $$
DECLARE t5 constant uuid := 'aaaaaaaa-0000-0000-0000-000000000005'; n_audit bigint;
BEGIN
  n_audit := (SELECT count(*) FROM public.audit_logs WHERE tenant_id = t5);
  PERFORM testh.expect('I0 t5 punya langganan, pembayaran, dan audit', EXISTS (SELECT 1 FROM public.tenant_subscriptions WHERE tenant_id = t5)
    AND EXISTS (SELECT 1 FROM public.subscription_payments WHERE tenant_id = t5) AND n_audit > 0);
  DELETE FROM public.subscription_payments WHERE tenant_id = t5;
  DELETE FROM public.tenant_subscriptions WHERE tenant_id = t5;
  PERFORM testh.expect('I1 DELETE per tenant_id (cara delete_tenant_permanently) tidak diblokir pelindung pembayaran',
    NOT EXISTS (SELECT 1 FROM public.subscription_payments WHERE tenant_id = t5));
  INSERT INTO public.tenant_subscriptions(tenant_id, plan_code, state) VALUES (t5, 'UMKM', 'ACTIVE');
  INSERT INTO public.subscription_payments(tenant_id, amount_idr, paid_at, period_start, period_end, method) VALUES (t5, 1, current_date, current_date, current_date + 30, 'CASH');
  DELETE FROM public.tenants WHERE id = t5;
  PERFORM testh.expect('I2 menghapus tenant menyapu langganan dan pembayaran (ON DELETE CASCADE)',
    NOT EXISTS (SELECT 1 FROM public.tenant_subscriptions WHERE tenant_id = t5) AND NOT EXISTS (SELECT 1 FROM public.subscription_payments WHERE tenant_id = t5));
  PERFORM testh.expect('I3 baris audit tenant itu tetap ada (immutable, tanpa FK)', (SELECT count(*) FROM public.audit_logs WHERE tenant_id = t5) = n_audit);
END $$;

-- J. Atribut fungsi -------------------------------------------------------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM testh.expect('J1 keenam fungsi baru ada, SECURITY DEFINER, search_path terkunci ke public dan pg_temp',
    (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prosecdef AND proname IN
      ('bv2_plan_write_audit', 'set_tenant_plan_v1', 'record_subscription_payment_v1', 'void_subscription_payment_v1', 'set_limit_overrides_v1', 'set_plan_setting_v1')
      AND proconfig @> ARRAY['search_path=public, pg_temp']) = 6);
  PERFORM testh.expect('J2 tidak ada trigger baru pada tabel yang sudah ada (tenants hanya pelindung T13)',
    (SELECT array_agg(tgname::text) FROM pg_trigger WHERE tgrelid = 'public.tenants'::regclass AND NOT tgisinternal) = ARRAY['bv2_guard_tenant_entitlement_trg']);
  PERFORM testh.expect('J3 tabel TP-1 tetap tanpa hak tulis klien (RPC satu-satunya jalur)',
    NOT has_table_privilege('authenticated', 'public.tenant_subscriptions', 'INSERT,UPDATE,DELETE') AND NOT has_table_privilege('authenticated', 'public.subscription_payments', 'INSERT,UPDATE,DELETE')
    AND NOT has_table_privilege('authenticated', 'public.plan_settings', 'INSERT,UPDATE,DELETE') AND NOT has_table_privilege('anon', 'public.tenant_subscriptions', 'SELECT'));
END $$;
