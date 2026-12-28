-- Skenario TP-2, bagian 1: akses (kriteria 1) dan set_tenant_plan_v1.
-- Tenant: t1 (Owner ...01, Bar ...02/...03, Purchasing ...04), t2 (Owner ...11), t3 status 'suspended', t4 status 'ACTIVE' (huruf besar),
-- t5 dan t6 dibuat di sini (status 'active'; t5 tanpa baris langganan). Super Admin: ...99.

CREATE FUNCTION testh.rpc(p_expr text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE r text;
BEGIN
  r := testh.call_as('authenticated', 'bbbbbbbb-0000-0000-0000-000000000099', p_expr);
  IF r LIKE 'ERR:%' THEN RAISE EXCEPTION 'RPC gagal tak terduga (%): %', r, p_expr; END IF;
  RETURN r::jsonb;
END $$;
CREATE FUNCTION testh.sa_err(p_expr text) RETURNS text LANGUAGE sql AS
  $$ SELECT testh.call_as('authenticated', 'bbbbbbbb-0000-0000-0000-000000000099', p_expr) $$;
CREATE FUNCTION testh.audit_n(p_action text DEFAULT NULL) RETURNS bigint LANGUAGE sql AS
  $$ SELECT count(*) FROM public.audit_logs WHERE p_action IS NULL OR action = p_action $$;
CREATE FUNCTION testh.today() RETURNS date LANGUAGE sql AS $$ SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date $$;
-- Tanggal 15 bulan depan (WIB): stabil terhadap pemangkasan akhir bulan, dan selalu >= 15 hari ke depan.
CREATE FUNCTION testh.d15() RETURNS date LANGUAGE sql AS $$ SELECT (date_trunc('month', testh.today()::timestamp) + interval '1 month' + interval '14 days')::date $$;

INSERT INTO public.tenants(id, name, company_name, status, plan_type) VALUES
  ('aaaaaaaa-0000-0000-0000-000000000005','t5','Tenant Lima','active','LANGKAH_AWAL'),
  ('aaaaaaaa-0000-0000-0000-000000000006','t6','Tenant Enam','active','LANGKAH_AWAL');
INSERT INTO public.tenant_subscriptions(tenant_id, plan_code, state, legacy_plan_type, note)
  VALUES ('aaaaaaaa-0000-0000-0000-000000000006','CUSTOM','ACTIVE','LANGKAH_AWAL','grandfathered uji');
-- t5 sengaja tanpa baris langganan (tenant baru yang dibuat panel sesudah TP-1).

-- A. Akses -------------------------------------------------------------------------------------------------------------------
DO $$
DECLARE
  t1 constant text := 'aaaaaaaa-0000-0000-0000-000000000001';
  sa constant uuid := 'bbbbbbbb-0000-0000-0000-000000000099';
  calls text[];
  uids uuid[] := ARRAY['bbbbbbbb-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002',
    'bbbbbbbb-0000-0000-0000-000000000003', 'bbbbbbbb-0000-0000-0000-000000000004', 'bbbbbbbb-0000-0000-0000-000000000011']::uuid[];
  c text; u uuid; fn text;
  n_audit bigint := testh.audit_n();
  h_subs text := (SELECT md5(string_agg(s::text, '|' ORDER BY tenant_id)) FROM public.tenant_subscriptions s);
  h_set text := (SELECT md5(string_agg(s::text, '|' ORDER BY key)) FROM public.plan_settings s);
BEGIN
  calls := ARRAY[
    format($f$public.set_tenant_plan_v1('%s','RESTO','ACTIVE')$f$, t1),
    format($f$public.record_subscription_payment_v1('%s',199000,current_date,1,'CASH')$f$, t1),
    $f$public.void_subscription_payment_v1(gen_random_uuid(),'x')$f$,
    format($f$public.set_limit_overrides_v1('%s','{}'::jsonb)$f$, t1),
    $f$public.set_plan_setting_v1('enforcement_enabled','true'::jsonb)$f$];
  FOREACH c IN ARRAY calls LOOP
    FOREACH u IN ARRAY uids LOOP
      PERFORM testh.expect('A1 role tenant ditolak 42501: ' || left(c, 34) || ' uid ' || right(u::text, 2), testh.call_as('authenticated', u, c) = 'ERR:42501');
    END LOOP;
    PERFORM testh.expect('A2 tanpa sesi ditolak 42501: ' || left(c, 34), testh.call_as('authenticated', NULL, c) = 'ERR:42501');
    PERFORM testh.expect('A3 anon ditolak 42501 (tanpa EXECUTE), juga dengan uid Super Admin: ' || left(c, 34),
      testh.call_as('anon', NULL, c) = 'ERR:42501' AND testh.call_as('anon', sa, c) = 'ERR:42501');
  END LOOP;
  FOREACH fn IN ARRAY ARRAY['set_tenant_plan_v1(uuid,text,text,timestamptz,date,text)',
    'record_subscription_payment_v1(uuid,integer,date,integer,text,text)', 'void_subscription_payment_v1(uuid,text)',
    'set_limit_overrides_v1(uuid,jsonb)', 'set_plan_setting_v1(text,jsonb)'] LOOP
    PERFORM testh.expect('A4 ACL ' || fn || ': authenticated ya, anon dan PUBLIC tidak',
      has_function_privilege('authenticated', 'public.' || fn, 'EXECUTE')
      AND NOT has_function_privilege('anon', 'public.' || fn, 'EXECUTE')
      AND NOT EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                      WHERE p.oid = ('public.' || fn)::regprocedure AND a.grantee = 0));
  END LOOP;
  PERFORM testh.expect('A5 pembantu audit tidak dapat dieksekusi anon dan authenticated',
    NOT has_function_privilege('anon', 'public.bv2_plan_write_audit(uuid,text,text,text,text,jsonb)', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.bv2_plan_write_audit(uuid,text,text,text,text,jsonb)', 'EXECUTE'));
  PERFORM testh.expect('A6 penolakan tidak meninggalkan efek (audit, langganan, pengaturan sama persis)',
    testh.audit_n() = n_audit
    AND (SELECT md5(string_agg(s::text, '|' ORDER BY tenant_id)) FROM public.tenant_subscriptions s) = h_subs
    AND (SELECT md5(string_agg(s::text, '|' ORDER BY key)) FROM public.plan_settings s) = h_set
    AND (SELECT count(*) FROM public.subscription_payments) = 0);
END $$;

-- B. set_tenant_plan_v1 --------------------------------------------------------------------------------------------------------
DO $$
DECLARE
  t1 constant text := 'aaaaaaaa-0000-0000-0000-000000000001';
  t4 constant text := 'aaaaaaaa-0000-0000-0000-000000000004';
  t5 constant text := 'aaaaaaaa-0000-0000-0000-000000000005';
  sa constant uuid := 'bbbbbbbb-0000-0000-0000-000000000099';
  today date := testh.today();
  r jsonb; n bigint; a record; s record;
BEGIN
  -- B1 uji coba tanpa tanggal = 14 hari (D-P4), paket RESTO, plan_type tenant ikut tersinkron.
  n := testh.audit_n();
  r := testh.rpc(format($q$public.set_tenant_plan_v1('%s','RESTO','TRIAL')$q$, t1));
  PERFORM testh.expect('B1a hasil TRIAL RESTO, status efektif TRIAL', r ->> 'state' = 'TRIAL' AND r ->> 'plan_code' = 'RESTO' AND r ->> 'effective_state' = 'TRIAL');
  PERFORM testh.expect('B1b akhir uji coba = sekarang + 14 hari', (r ->> 'trial_ends_at')::timestamptz BETWEEN now() + interval '13 days 23 hours' AND now() + interval '14 days 1 hour');
  PERFORM testh.expect('B1c periode kosong pada TRIAL', r -> 'period_end' = 'null'::jsonb AND r -> 'period_start' = 'null'::jsonb);
  PERFORM testh.expect('B1d tenants.plan_type tersinkron ke RESTO (melewati pelindung T13)', (SELECT plan_type FROM public.tenants WHERE id = t1::uuid) = 'RESTO');
  PERFORM testh.expect('B1e legacy_plan_type tidak berubah', (SELECT legacy_plan_type FROM public.tenant_subscriptions WHERE tenant_id = t1::uuid) = 'LANGKAH_AWAL');
  PERFORM testh.expect('B1f batas efektif mengikuti paket RESTO', (public.bv2_tenant_limits(t1::uuid) ->> 'max_branches') = '3');
  PERFORM testh.expect('B1g tepat satu baris audit SET_TENANT_PLAN', testh.audit_n() = n + 1 AND testh.audit_n('SET_TENANT_PLAN') = 1);
  SELECT * INTO a FROM public.audit_logs WHERE action = 'SET_TENANT_PLAN' ORDER BY id DESC LIMIT 1;
  PERFORM testh.expect('B1h audit: tenant, pelaku, nama pelaku, sebelum CUSTOM sesudah RESTO',
    a.tenant_id = t1::uuid AND a.user_id = sa AND a.actor_name = 'SA Test' AND a.table_name = 'tenant_subscriptions' AND a.is_system IS FALSE
    AND a.details -> 'before' ->> 'plan_code' = 'CUSTOM' AND a.details -> 'after' ->> 'plan_code' = 'RESTO' AND a.description LIKE '%RESTO (TRIAL)%');

  -- B2 ACTIVE dengan akhir periode: periode mulai hari ini, akhir uji coba dikosongkan.
  r := testh.rpc(format($q$public.set_tenant_plan_v1('%s','RESTO','ACTIVE',NULL,'%s'::date,'  perpanjangan manual  ')$q$, t1, today + 10));
  SELECT * INTO s FROM public.tenant_subscriptions WHERE tenant_id = t1::uuid;
  PERFORM testh.expect('B2a ACTIVE dengan periode today..today+10, trial kosong, status efektif ACTIVE',
    s.state = 'ACTIVE' AND s.period_start = today AND s.period_end = today + 10 AND s.trial_ends_at IS NULL AND r ->> 'effective_state' = 'ACTIVE');
  PERFORM testh.expect('B2b catatan dipangkas', s.note = 'perpanjangan manual' AND s.updated_by = sa);
  r := testh.rpc(format($q$public.set_tenant_plan_v1('%s','RESTO','ACTIVE',NULL,'%s'::date,'   ')$q$, t1, today - 3));
  SELECT * INTO s FROM public.tenant_subscriptions WHERE tenant_id = t1::uuid;
  PERFORM testh.expect('B2c catatan kosong menjadi NULL; akhir periode lampau 3 hari = GRACE; periode_start tidak melewati akhir',
    s.note IS NULL AND r ->> 'effective_state' = 'GRACE' AND s.period_start <= s.period_end AND s.period_end = today - 3);
  r := testh.rpc(format($q$public.set_tenant_plan_v1('%s','UMKM','ACTIVE')$q$, t1));
  SELECT * INTO s FROM public.tenant_subscriptions WHERE tenant_id = t1::uuid;
  PERFORM testh.expect('B2d ACTIVE tanpa akhir periode: periode kosong, status ACTIVE, plan_type UMKM, batas cabang 1',
    s.period_start IS NULL AND s.period_end IS NULL AND r ->> 'effective_state' = 'ACTIVE'
    AND (SELECT plan_type FROM public.tenants WHERE id = t1::uuid) = 'UMKM' AND (public.bv2_tenant_limits(t1::uuid) ->> 'max_branches') = '1');

  -- B3 override hanya hidup pada CUSTOM: beralih dari CUSTOM mengosongkannya; CUSTOM ke CUSTOM mempertahankannya.
  PERFORM testh.rpc(format($q$public.set_tenant_plan_v1('%s','CUSTOM','ACTIVE')$q$, t1));
  PERFORM testh.rpc(format($q$public.set_limit_overrides_v1('%s','{"max_branches":9}'::jsonb)$q$, t1));
  PERFORM testh.rpc(format($q$public.set_tenant_plan_v1('%s','CUSTOM','ACTIVE',NULL,NULL,'tetap custom')$q$, t1));
  PERFORM testh.expect('B3a CUSTOM ke CUSTOM mempertahankan override', (SELECT limit_overrides FROM public.tenant_subscriptions WHERE tenant_id = t1::uuid) = '{"max_branches": 9}'::jsonb);
  PERFORM testh.rpc(format($q$public.set_tenant_plan_v1('%s','UMKM','ACTIVE')$q$, t1));
  PERFORM testh.expect('B3b pindah ke UMKM mengosongkan override', (SELECT limit_overrides FROM public.tenant_subscriptions WHERE tenant_id = t1::uuid) = '{}'::jsonb);
  PERFORM testh.rpc(format($q$public.set_tenant_plan_v1('%s','CUSTOM','ACTIVE')$q$, t1));
  PERFORM testh.expect('B3c kembali ke CUSTOM tidak menghidupkan override lama', (SELECT limit_overrides FROM public.tenant_subscriptions WHERE tenant_id = t1::uuid) = '{}'::jsonb);

  -- B4 tenant tanpa baris langganan (dibuat sesudah TP-1) mendapat baris baru; sebelum bernilai null pada audit.
  PERFORM testh.expect('B4a t5 awalnya tanpa langganan; status efektif ACTIVE (perilaku sebelum fitur)',
    NOT EXISTS (SELECT 1 FROM public.tenant_subscriptions WHERE tenant_id = t5::uuid) AND public.bv2_tenant_effective_state(t5::uuid) = 'ACTIVE');
  r := testh.rpc(format($q$public.set_tenant_plan_v1('%s','UMKM','TRIAL','%s'::timestamptz)$q$, t5, (now() + interval '3 days')::text));
  SELECT * INTO a FROM public.audit_logs WHERE action = 'SET_TENANT_PLAN' AND tenant_id = t5::uuid;
  PERFORM testh.expect('B4b baris dibuat, trial 3 hari, sebelum audit null',
    (SELECT state FROM public.tenant_subscriptions WHERE tenant_id = t5::uuid) = 'TRIAL' AND a.details -> 'before' = 'null'::jsonb AND r ->> 'effective_state' = 'TRIAL');
  r := testh.rpc(format($q$public.set_tenant_plan_v1('%s','UMKM','TRIAL','%s'::timestamptz)$q$, t5, (now() - interval '1 minute')::text));
  PERFORM testh.expect('B4c uji coba lewat tanggal = SUSPENDED', r ->> 'effective_state' = 'SUSPENDED');

  -- B5 plan_type lama bukan LANGKAH_AWAL tetap disinkronkan; legacy menyimpan nilai asal.
  PERFORM testh.rpc(format($q$public.set_tenant_plan_v1('%s','UMKM','ACTIVE')$q$, t4));
  PERFORM testh.expect('B5 t4: plan_type PRO menjadi UMKM, legacy_plan_type tetap PRO',
    (SELECT plan_type FROM public.tenants WHERE id = t4::uuid) = 'UMKM' AND (SELECT legacy_plan_type FROM public.tenant_subscriptions WHERE tenant_id = t4::uuid) = 'PRO');

  -- B6 validasi: setiap penolakan tepat 22023 atau P0002 dan tidak menambah audit.
  n := testh.audit_n();
  PERFORM testh.expect('B6a paket tidak ada', testh.sa_err(format($q$public.set_tenant_plan_v1('%s','GOLD','ACTIVE')$q$, t1)) = 'ERR:22023');
  PERFORM testh.expect('B6b paket NULL', testh.sa_err(format($q$public.set_tenant_plan_v1('%s',NULL,'ACTIVE')$q$, t1)) = 'ERR:22023');
  PERFORM testh.expect('B6c status GRACE tidak boleh disimpan', testh.sa_err(format($q$public.set_tenant_plan_v1('%s','UMKM','GRACE')$q$, t1)) = 'ERR:22023');
  PERFORM testh.expect('B6d TRIAL dengan akhir periode', testh.sa_err(format($q$public.set_tenant_plan_v1('%s','UMKM','TRIAL',NULL,'%s'::date)$q$, t1, today + 5)) = 'ERR:22023');
  PERFORM testh.expect('B6e ACTIVE dengan akhir uji coba', testh.sa_err(format($q$public.set_tenant_plan_v1('%s','UMKM','ACTIVE','%s'::timestamptz)$q$, t1, (now() + interval '1 day')::text)) = 'ERR:22023');
  PERFORM testh.expect('B6f tenant tidak ada', testh.sa_err($q$public.set_tenant_plan_v1(gen_random_uuid(),'UMKM','ACTIVE')$q$) = 'ERR:P0002');
  PERFORM testh.expect('B6g tenant NULL', testh.sa_err($q$public.set_tenant_plan_v1(NULL,'UMKM','ACTIVE')$q$) = 'ERR:22023');
  PERFORM testh.expect('B6h penolakan tidak menulis audit', testh.audit_n() = n);
END $$;
