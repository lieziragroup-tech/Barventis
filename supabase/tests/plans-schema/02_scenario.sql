-- Skenario TP-1. Setiap asersi mencetak "OK ..." atau menghentikan seluruh proses dengan "ASSERT GAGAL: ...".
-- Tenant: 01 aktif (LANGKAH_AWAL), 02 aktif, 03 suspended, 04 status 'ACTIVE' huruf besar.

-- A. Katalog -------------------------------------------------------------------------------------------------------------
DO $$
DECLARE r record;
BEGIN
  PERFORM testh.expect('A1 tiga paket ada', (SELECT count(*) FROM public.subscription_plans) = 3);
  SELECT * INTO r FROM public.subscription_plans WHERE code = 'UMKM';
  PERFORM testh.expect('A2 UMKM sesuai matriks PRD', r.price_idr = 50000 AND r.max_branches = 1 AND r.max_active_users = 3
    AND r.max_recipes = 100 AND r.max_materials = 300 AND r.max_pos_orders_per_day = 150 AND r.pos_soft_buffer_pct = 10
    AND r.features = '{"central_ibt": false, "po_flow": false}'::jsonb);
  SELECT * INTO r FROM public.subscription_plans WHERE code = 'RESTO';
  PERFORM testh.expect('A3 RESTO sesuai matriks PRD', r.price_idr = 199000 AND r.max_branches = 3 AND r.max_active_users = 15
    AND r.max_recipes = 500 AND r.max_materials = 1500 AND r.max_pos_orders_per_day = 1500 AND r.pos_soft_buffer_pct = 10
    AND r.features = '{"central_ibt": true, "po_flow": true}'::jsonb);
  SELECT * INTO r FROM public.subscription_plans WHERE code = 'CUSTOM';
  PERFORM testh.expect('A4 CUSTOM tanpa harga dan tanpa batas', r.price_idr IS NULL AND r.max_branches IS NULL
    AND r.max_active_users IS NULL AND r.max_recipes IS NULL AND r.max_materials IS NULL AND r.max_pos_orders_per_day IS NULL
    AND r.features = '{"central_ibt": true, "po_flow": true}'::jsonb);
  PERFORM testh.expect('A5 batas negatif ditolak', testh.run_as('postgres', NULL,
    $q$ INSERT INTO public.subscription_plans(code,name,sort_order,max_branches) VALUES ('NEG','Neg',99,-1) $q$) = 'ERR:23514');
END $$;

-- B. Backfill netral ---------------------------------------------------------------------------------------------------------
DO $$ BEGIN
  PERFORM testh.expect('B1 satu langganan per tenant', (SELECT count(*) FROM public.tenant_subscriptions) = (SELECT count(*) FROM public.tenants)
    AND (SELECT count(*) FROM public.tenants) = 4);
  PERFORM testh.expect('B2 semua CUSTOM ACTIVE tanpa akhir periode dan tanpa override', NOT EXISTS (
    SELECT 1 FROM public.tenant_subscriptions WHERE plan_code <> 'CUSTOM' OR state <> 'ACTIVE' OR period_end IS NOT NULL
      OR period_start IS NOT NULL OR trial_ends_at IS NOT NULL OR limit_overrides <> '{}'::jsonb OR grace_days <> 7));
  PERFORM testh.expect('B3 legacy_plan_type tersimpan', (SELECT legacy_plan_type FROM public.tenant_subscriptions WHERE tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 'LANGKAH_AWAL'
    AND (SELECT legacy_plan_type FROM public.tenant_subscriptions WHERE tenant_id = 'aaaaaaaa-0000-0000-0000-000000000002') = 'TUMBUH_BERSAMA'
    AND (SELECT legacy_plan_type FROM public.tenant_subscriptions WHERE tenant_id = 'aaaaaaaa-0000-0000-0000-000000000004') = 'PRO');
  PERFORM testh.expect('B4 tenants.plan_type tidak berubah', (SELECT plan_type FROM public.tenants WHERE id = 'aaaaaaaa-0000-0000-0000-000000000001') = 'LANGKAH_AWAL'
    AND (SELECT plan_type FROM public.tenants WHERE id = 'aaaaaaaa-0000-0000-0000-000000000002') = 'TUMBUH_BERSAMA'
    AND (SELECT plan_type FROM public.tenants WHERE id = 'aaaaaaaa-0000-0000-0000-000000000004') = 'PRO');
  PERFORM testh.expect('B5 saklar penegakan mati', NOT public.bv2_plan_enforcement_enabled()
    AND (SELECT value FROM public.plan_settings WHERE key = 'enforcement_enabled') = 'false'::jsonb);
END $$;

-- C. Status efektif ----------------------------------------------------------------------------------------------------------
DO $$
DECLARE
  t1 uuid := 'aaaaaaaa-0000-0000-0000-000000000001';
  t2 uuid := 'aaaaaaaa-0000-0000-0000-000000000002';
  today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
BEGIN
  PERFORM testh.expect('C1 CUSTOM tanpa akhir periode: ACTIVE', public.bv2_tenant_effective_state(t1) = 'ACTIVE');
  UPDATE public.tenant_subscriptions SET period_end = today WHERE tenant_id = t1;
  PERFORM testh.expect('C2 hari terakhir periode: ACTIVE', public.bv2_tenant_effective_state(t1) = 'ACTIVE');
  UPDATE public.tenant_subscriptions SET period_end = today - 1 WHERE tenant_id = t1;
  PERFORM testh.expect('C3 sehari setelah periode: GRACE', public.bv2_tenant_effective_state(t1) = 'GRACE');
  UPDATE public.tenant_subscriptions SET period_end = today - 7 WHERE tenant_id = t1;
  PERFORM testh.expect('C4 hari tenggang terakhir (7): GRACE', public.bv2_tenant_effective_state(t1) = 'GRACE');
  UPDATE public.tenant_subscriptions SET period_end = today - 8 WHERE tenant_id = t1;
  PERFORM testh.expect('C5 sehari setelah tenggang: SUSPENDED', public.bv2_tenant_effective_state(t1) = 'SUSPENDED');
  UPDATE public.tenant_subscriptions SET period_end = today - 1, grace_days = 0 WHERE tenant_id = t1;
  PERFORM testh.expect('C6 tenggang 0 hari: SUSPENDED sehari setelah periode', public.bv2_tenant_effective_state(t1) = 'SUSPENDED');
  UPDATE public.tenant_subscriptions SET period_end = today, grace_days = 0 WHERE tenant_id = t1;
  PERFORM testh.expect('C7 tenggang 0 hari, hari terakhir: ACTIVE', public.bv2_tenant_effective_state(t1) = 'ACTIVE');
  UPDATE public.tenant_subscriptions SET period_end = NULL, grace_days = 7 WHERE tenant_id = t1;

  UPDATE public.tenant_subscriptions SET state = 'TRIAL', trial_ends_at = now() + interval '1 hour' WHERE tenant_id = t1;
  PERFORM testh.expect('C8 trial belum habis: TRIAL', public.bv2_tenant_effective_state(t1) = 'TRIAL');
  UPDATE public.tenant_subscriptions SET trial_ends_at = now() - interval '1 second' WHERE tenant_id = t1;
  PERFORM testh.expect('C9 trial habis: SUSPENDED (tanpa tenggang)', public.bv2_tenant_effective_state(t1) = 'SUSPENDED');
  UPDATE public.tenant_subscriptions SET state = 'ACTIVE', trial_ends_at = NULL WHERE tenant_id = t1;

  PERFORM testh.expect('C10 tenants.status suspended: SUSPENDED', public.bv2_tenant_effective_state('aaaaaaaa-0000-0000-0000-000000000003') = 'SUSPENDED');
  PERFORM testh.expect('C11 status "ACTIVE" huruf besar: SUSPENDED (sama dengan gerbang login)', public.bv2_tenant_effective_state('aaaaaaaa-0000-0000-0000-000000000004') = 'SUSPENDED');
  PERFORM testh.expect('C12 tenant tidak ada: NULL', public.bv2_tenant_effective_state('aaaaaaaa-0000-0000-0000-0000000000ff') IS NULL);

  DELETE FROM public.tenant_subscriptions WHERE tenant_id = t2;
  PERFORM testh.expect('C13 tanpa baris langganan: ACTIVE (perilaku lama)', public.bv2_tenant_effective_state(t2) = 'ACTIVE');
  INSERT INTO public.tenant_subscriptions (tenant_id, plan_code, state, legacy_plan_type, note)
    VALUES (t2, 'CUSTOM', 'ACTIVE', 'TUMBUH_BERSAMA', 'grandfathered TP-1: tanpa batas, tanpa akhir periode');
END $$;

-- D. Batas efektif dan batasan data ---------------------------------------------------------------------------------------------
DO $$
DECLARE
  t1 uuid := 'aaaaaaaa-0000-0000-0000-000000000001';
  t2 uuid := 'aaaaaaaa-0000-0000-0000-000000000002';
  l jsonb;
BEGIN
  l := public.bv2_tenant_limits(t1);
  PERFORM testh.expect('D1 CUSTOM: semua batas tak terbatas (JSON null)', l -> 'max_branches' = 'null'::jsonb AND l -> 'max_active_users' = 'null'::jsonb
    AND l -> 'max_recipes' = 'null'::jsonb AND l -> 'max_materials' = 'null'::jsonb AND l -> 'max_pos_orders_per_day' = 'null'::jsonb);
  UPDATE public.tenant_subscriptions SET plan_code = 'UMKM' WHERE tenant_id = t1;
  l := public.bv2_tenant_limits(t1);
  PERFORM testh.expect('D2 batas UMKM terbaca', (l ->> 'max_branches') = '1' AND (l ->> 'max_active_users') = '3' AND (l ->> 'max_recipes') = '100'
    AND (l ->> 'max_materials') = '300' AND (l ->> 'max_pos_orders_per_day') = '150' AND (l ->> 'pos_soft_buffer_pct') = '10'
    AND (l -> 'features' ->> 'central_ibt') = 'false' AND (l -> 'features' ->> 'po_flow') = 'false');
  UPDATE public.tenant_subscriptions SET limit_overrides = '{"max_branches": 2}'::jsonb WHERE tenant_id = t1;
  l := public.bv2_tenant_limits(t1);
  PERFORM testh.expect('D3 override menang atas paket; kunci lain tetap dari paket', (l ->> 'max_branches') = '2' AND (l ->> 'max_active_users') = '3');
  UPDATE public.tenant_subscriptions SET limit_overrides = '{"max_branches": null}'::jsonb WHERE tenant_id = t1;
  l := public.bv2_tenant_limits(t1);
  PERFORM testh.expect('D4 override JSON null = tak terbatas', l -> 'max_branches' = 'null'::jsonb AND (l ->> 'max_active_users') = '3');
  UPDATE public.tenant_subscriptions SET limit_overrides = '{"features": {"central_ibt": true, "po_flow": false}}'::jsonb WHERE tenant_id = t1;
  l := public.bv2_tenant_limits(t1);
  PERFORM testh.expect('D5 override fitur menggantikan objek fitur', (l -> 'features' ->> 'central_ibt') = 'true' AND (l -> 'features' ->> 'po_flow') = 'false');
  UPDATE public.tenant_subscriptions SET plan_code = 'CUSTOM', limit_overrides = '{}'::jsonb WHERE tenant_id = t1;

  DELETE FROM public.tenant_subscriptions WHERE tenant_id = t2;
  l := public.bv2_tenant_limits(t2);
  PERFORM testh.expect('D6 tanpa langganan: tak terbatas dan semua fitur menyala', l -> 'max_materials' = 'null'::jsonb
    AND (l -> 'features' ->> 'central_ibt') = 'true' AND (l -> 'features' ->> 'po_flow') = 'true');
  INSERT INTO public.tenant_subscriptions (tenant_id, plan_code, state, legacy_plan_type, note)
    VALUES (t2, 'CUSTOM', 'ACTIVE', 'TUMBUH_BERSAMA', 'grandfathered TP-1: tanpa batas, tanpa akhir periode');

  PERFORM testh.expect('D7 kunci override tidak dikenal ditolak', testh.run_as('postgres', NULL,
    $q$ UPDATE public.tenant_subscriptions SET limit_overrides = '{"bogus": 1}'::jsonb WHERE tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001' $q$) = 'ERR:23514');
  PERFORM testh.expect('D8 override bukan objek ditolak', testh.run_as('postgres', NULL,
    $q$ UPDATE public.tenant_subscriptions SET limit_overrides = '[1]'::jsonb WHERE tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001' $q$) = 'ERR:23514');
  PERFORM testh.expect('D9 TRIAL tanpa trial_ends_at ditolak', testh.run_as('postgres', NULL,
    $q$ UPDATE public.tenant_subscriptions SET state = 'TRIAL', trial_ends_at = NULL WHERE tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001' $q$) = 'ERR:23514');
  PERFORM testh.expect('D10 period_end sebelum period_start ditolak', testh.run_as('postgres', NULL,
    $q$ UPDATE public.tenant_subscriptions SET period_start = current_date, period_end = current_date - 1 WHERE tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001' $q$) = 'ERR:23514');
  PERFORM testh.expect('D11 grace_days di luar 0..60 ditolak', testh.run_as('postgres', NULL,
    $q$ UPDATE public.tenant_subscriptions SET grace_days = 61 WHERE tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001' $q$) = 'ERR:23514');
  PERFORM testh.expect('D12 paket tidak ada ditolak (FK)', testh.run_as('postgres', NULL,
    $q$ UPDATE public.tenant_subscriptions SET plan_code = 'NOPE' WHERE tenant_id = 'aaaaaaaa-0000-0000-0000-000000000001' $q$) = 'ERR:23503');
END $$;

-- E. Definisi pemakaian ----------------------------------------------------------------------------------------------------------
DO $$
DECLARE
  t1 uuid := 'aaaaaaaa-0000-0000-0000-000000000001';
  tomorrow_start timestamptz := (((now() AT TIME ZONE 'Asia/Jakarta')::date + 1)::timestamp AT TIME ZONE 'Asia/Jakarta');
BEGIN
  PERFORM testh.expect('E1 cabang: hanya yang aktif (2 dari 3)', public.bv2_plan_usage(t1, 'branches') = 2);
  PERFORM testh.expect('E2 akun: hanya yang aktif (4 dari 5)', public.bv2_plan_usage(t1, 'users') = 4);
  PERFORM testh.expect('E3 resep: nama unik tanpa beda huruf/spasi tepi, tanpa yang terhapus (2)', public.bv2_plan_usage(t1, 'recipes') = 2);
  PERFORM testh.expect('E4 bahan: nama unik lintas cabang tanpa yang nonaktif (2 dari 5 baris)', public.bv2_plan_usage(t1, 'materials') = 2);
  PERFORM testh.expect('E5 kasir: hari WIB ini, awal hari termasuk, satu detik sebelumnya tidak (2)', public.bv2_plan_usage(t1, 'pos_orders') = 2);
  INSERT INTO public.pos_orders(tenant_id, created_at) VALUES (t1, tomorrow_start);
  PERFORM testh.expect('E6 kasir: awal hari berikutnya tidak dihitung (tetap 2)', public.bv2_plan_usage(t1, 'pos_orders') = 2);
  DELETE FROM public.pos_orders WHERE tenant_id = t1 AND created_at = tomorrow_start;
  PERFORM testh.expect('E7 pemakaian terisolasi per tenant', public.bv2_plan_usage('aaaaaaaa-0000-0000-0000-000000000002', 'materials') = 1
    AND public.bv2_plan_usage('aaaaaaaa-0000-0000-0000-000000000002', 'branches') = 1);
  PERFORM testh.expect('E8 sumber tidak dikenal ditolak', testh.run_as('postgres', NULL, $q$ SELECT public.bv2_plan_usage('aaaaaaaa-0000-0000-0000-000000000001', 'bogus') $q$) = 'ERR:22023');
END $$;

-- F. get_my_entitlements_v1 dan akses fungsi -------------------------------------------------------------------------------------
DO $$
DECLARE
  t1 uuid := 'aaaaaaaa-0000-0000-0000-000000000001';
  t2 uuid := 'aaaaaaaa-0000-0000-0000-000000000002';
  owner1 uuid := 'bbbbbbbb-0000-0000-0000-000000000001';
  bar1 uuid := 'bbbbbbbb-0000-0000-0000-000000000002';
  head1 uuid := 'bbbbbbbb-0000-0000-0000-000000000003';
  pur1 uuid := 'bbbbbbbb-0000-0000-0000-000000000004';
  inactive1 uuid := 'bbbbbbbb-0000-0000-0000-000000000005';
  owner2 uuid := 'bbbbbbbb-0000-0000-0000-000000000011';
  sup uuid := 'bbbbbbbb-0000-0000-0000-000000000099';
  v jsonb;
BEGIN
  v := testh.call_as('authenticated', owner1, 'public.get_my_entitlements_v1()')::jsonb;
  PERFORM testh.expect('F1 Owner: paket, status, batas, fitur', v ->> 'plan_code' = 'CUSTOM' AND v ->> 'state' = 'ACTIVE' AND (v ->> 'has_subscription') = 'true'
    AND v -> 'limits' ? 'max_branches' AND v -> 'features' ? 'central_ibt' AND NOT (v -> 'limits' ? 'features'));
  PERFORM testh.expect('F2 Owner: pemakaian benar', v -> 'usage' ->> 'branches' = '2' AND v -> 'usage' ->> 'users' = '4' AND v -> 'usage' ->> 'recipes' = '2'
    AND v -> 'usage' ->> 'materials' = '2' AND v -> 'usage' ->> 'pos_orders_today' = '2');
  PERFORM testh.expect('F3 Owner CUSTOM tanpa batas: tidak ada over_limit', jsonb_array_length(v -> 'over_limit') = 0 AND (v ->> 'days_left') IS NULL);

  UPDATE public.tenant_subscriptions SET plan_code = 'UMKM', limit_overrides = '{"max_materials": 1}'::jsonb WHERE tenant_id = t1;
  v := testh.call_as('authenticated', owner1, 'public.get_my_entitlements_v1()')::jsonb;
  PERFORM testh.expect('F4 over_limit memuat cabang, akun, dan bahan (override 1) saja',
    (SELECT array_agg(e ->> 'resource' ORDER BY e ->> 'resource') FROM jsonb_array_elements(v -> 'over_limit') e) = ARRAY['branches','materials','users']
    AND (SELECT (e ->> 'limit')::int FROM jsonb_array_elements(v -> 'over_limit') e WHERE e ->> 'resource' = 'materials') = 1
    AND (SELECT (e ->> 'current')::int FROM jsonb_array_elements(v -> 'over_limit') e WHERE e ->> 'resource' = 'users') = 4);

  UPDATE public.tenant_subscriptions SET period_end = (now() AT TIME ZONE 'Asia/Jakarta')::date + 10 WHERE tenant_id = t1;
  v := testh.call_as('authenticated', owner1, 'public.get_my_entitlements_v1()')::jsonb;
  PERFORM testh.expect('F5 days_left dari period_end', (v ->> 'days_left') = '10' AND v ->> 'plan_name' = 'UMKM');
  UPDATE public.tenant_subscriptions SET period_end = (now() AT TIME ZONE 'Asia/Jakarta')::date - 3 WHERE tenant_id = t1;
  v := testh.call_as('authenticated', owner1, 'public.get_my_entitlements_v1()')::jsonb;
  PERFORM testh.expect('F6 masa tenggang: state GRACE dan days_left negatif', v ->> 'state' = 'GRACE' AND (v ->> 'days_left') = '-3');
  UPDATE public.tenant_subscriptions SET state = 'TRIAL', period_end = NULL, trial_ends_at = now() + interval '5 days' WHERE tenant_id = t1;
  v := testh.call_as('authenticated', owner1, 'public.get_my_entitlements_v1()')::jsonb;
  PERFORM testh.expect('F7 trial: state TRIAL dan days_left dari trial_ends_at', v ->> 'state' = 'TRIAL' AND (v ->> 'days_left') IN ('4','5'));

  FOREACH v IN ARRAY ARRAY[
      testh.call_as('authenticated', bar1, 'public.get_my_entitlements_v1()')::jsonb,
      testh.call_as('authenticated', head1, 'public.get_my_entitlements_v1()')::jsonb,
      testh.call_as('authenticated', pur1, 'public.get_my_entitlements_v1()')::jsonb] LOOP
    PERFORM testh.expect('F8 non-Owner: batas, fitur, status ada; usage, masa berlaku, over_limit tidak',
      v ? 'limits' AND v ? 'features' AND v ? 'state' AND NOT (v ? 'usage') AND NOT (v ? 'period_end') AND NOT (v ? 'over_limit')
      AND NOT (v ? 'days_left') AND NOT (v ? 'trial_ends_at'));
  END LOOP;

  UPDATE public.tenant_subscriptions SET plan_code = 'CUSTOM', state = 'ACTIVE', trial_ends_at = NULL, period_end = NULL, limit_overrides = '{}'::jsonb WHERE tenant_id = t1;
  UPDATE public.tenant_subscriptions SET plan_code = 'RESTO' WHERE tenant_id = t2;
  v := testh.call_as('authenticated', owner2, 'public.get_my_entitlements_v1()')::jsonb;
  PERFORM testh.expect('F9 Owner tenant lain hanya melihat tenantnya sendiri', v ->> 'plan_code' = 'RESTO' AND v -> 'usage' ->> 'branches' = '1' AND v -> 'usage' ->> 'materials' = '1');
  UPDATE public.tenant_subscriptions SET plan_code = 'CUSTOM' WHERE tenant_id = t2;

  v := testh.call_as('authenticated', sup, 'public.get_my_entitlements_v1()')::jsonb;
  PERFORM testh.expect('F10 Super Admin tanpa tenant: superadmin, tak terbatas', (v ->> 'superadmin') = 'true' AND v -> 'limits' -> 'max_branches' = 'null'::jsonb AND v ->> 'state' = 'ACTIVE');
  PERFORM testh.expect('F11 akun nonaktif ditolak (AUTH)', testh.call_as('authenticated', inactive1, 'public.get_my_entitlements_v1()') = 'ERR:P0001');
  PERFORM testh.expect('F12 tanpa sesi ditolak (AUTH)', testh.call_as('authenticated', NULL, 'public.get_my_entitlements_v1()') = 'ERR:P0001');
  PERFORM testh.expect('F13 anon tidak dapat memanggil', testh.call_as('anon', NULL, 'public.get_my_entitlements_v1()') = 'ERR:42501');
  PERFORM testh.expect('F14 authenticated tidak dapat memanggil fungsi bantu internal',
    testh.call_as('authenticated', owner1, format('public.bv2_tenant_limits(%L)', t1)) = 'ERR:42501'
    AND testh.call_as('authenticated', owner1, format('public.bv2_tenant_effective_state(%L)', t1)) = 'ERR:42501'
    AND testh.call_as('authenticated', owner1, format('public.bv2_plan_usage(%L, ''branches'')', t1)) = 'ERR:42501'
    AND testh.call_as('authenticated', owner1, 'public.bv2_plan_enforcement_enabled()') = 'ERR:42501'
    AND testh.call_as('anon', NULL, format('public.bv2_tenant_limits(%L)', t1)) = 'ERR:42501');
END $$;

-- G. Hak akses tabel dan RLS -------------------------------------------------------------------------------------------------
INSERT INTO public.subscription_payments(id, tenant_id, amount_idr, paid_at, period_start, period_end, method, reference_note)
VALUES ('dddddddd-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001',199000,current_date,current_date,current_date + 30,'TRANSFER','uji');

DO $$
DECLARE
  owner1 uuid := 'bbbbbbbb-0000-0000-0000-000000000001';
  bar1 uuid := 'bbbbbbbb-0000-0000-0000-000000000002';
  owner2 uuid := 'bbbbbbbb-0000-0000-0000-000000000011';
  sup uuid := 'bbbbbbbb-0000-0000-0000-000000000099';
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['public.subscription_plans','public.tenant_subscriptions','public.subscription_payments','public.plan_settings'] LOOP
    PERFORM testh.expect('G1 ' || tbl || ': authenticated hanya SELECT',
      has_table_privilege('authenticated', tbl, 'SELECT') AND NOT has_table_privilege('authenticated', tbl, 'INSERT')
      AND NOT has_table_privilege('authenticated', tbl, 'UPDATE') AND NOT has_table_privilege('authenticated', tbl, 'DELETE')
      AND NOT has_table_privilege('authenticated', tbl, 'TRUNCATE') AND NOT has_table_privilege('authenticated', tbl, 'REFERENCES')
      AND NOT has_table_privilege('authenticated', tbl, 'TRIGGER'));
    PERFORM testh.expect('G2 ' || tbl || ': anon tanpa hak apa pun',
      NOT has_table_privilege('anon', tbl, 'SELECT') AND NOT has_table_privilege('anon', tbl, 'INSERT')
      AND NOT has_table_privilege('anon', tbl, 'UPDATE') AND NOT has_table_privilege('anon', tbl, 'DELETE'));
    PERFORM testh.expect('G3 ' || tbl || ': RLS aktif', (SELECT relrowsecurity FROM pg_class WHERE oid = tbl::regclass));
  END LOOP;

  PERFORM testh.expect('G4 katalog terbaca semua role tenant', testh.call_as('authenticated', owner1, '(SELECT count(*) FROM public.subscription_plans)') = '3'
    AND testh.call_as('authenticated', bar1, '(SELECT count(*) FROM public.subscription_plans)') = '3');
  PERFORM testh.expect('G5 langganan: Owner hanya barisnya sendiri', testh.call_as('authenticated', owner1, '(SELECT count(*) FROM public.tenant_subscriptions)') = '1'
    AND testh.call_as('authenticated', owner2, '(SELECT count(*) FROM public.tenant_subscriptions)') = '1');
  PERFORM testh.expect('G6 langganan: Bar tidak melihat baris', testh.call_as('authenticated', bar1, '(SELECT count(*) FROM public.tenant_subscriptions)') = '0');
  PERFORM testh.expect('G7 langganan: Super Admin melihat semua (4)', testh.call_as('authenticated', sup, '(SELECT count(*) FROM public.tenant_subscriptions)') = '4');
  PERFORM testh.expect('G8 pembayaran: hanya Super Admin', testh.call_as('authenticated', owner1, '(SELECT count(*) FROM public.subscription_payments)') = '0'
    AND testh.call_as('authenticated', sup, '(SELECT count(*) FROM public.subscription_payments)') = '1');
  PERFORM testh.expect('G9 pengaturan: hanya Super Admin', testh.call_as('authenticated', owner1, '(SELECT count(*) FROM public.plan_settings)') = '0'
    AND testh.call_as('authenticated', sup, '(SELECT count(*) FROM public.plan_settings)') = '1');
  PERFORM testh.expect('G10 anon tidak dapat membaca tabel baru', testh.call_as('anon', NULL, '(SELECT count(*) FROM public.subscription_plans)') = 'ERR:42501');

  PERFORM testh.expect('G11 Owner tidak dapat menulis langsung ke langganan', testh.run_as('authenticated', owner1,
    $q$ UPDATE public.tenant_subscriptions SET plan_code = 'RESTO' $q$) = 'ERR:42501'
    AND testh.run_as('authenticated', owner1, $q$ INSERT INTO public.tenant_subscriptions(tenant_id, plan_code, state) VALUES ('aaaaaaaa-0000-0000-0000-000000000003','CUSTOM','ACTIVE') $q$) = 'ERR:42501'
    AND testh.run_as('authenticated', owner1, $q$ DELETE FROM public.tenant_subscriptions $q$) = 'ERR:42501');
  PERFORM testh.expect('G12 Owner tidak dapat mengubah katalog, pembayaran, atau saklar', testh.run_as('authenticated', owner1,
    $q$ UPDATE public.subscription_plans SET price_idr = 1 $q$) = 'ERR:42501'
    AND testh.run_as('authenticated', owner1, $q$ DELETE FROM public.subscription_payments $q$) = 'ERR:42501'
    AND testh.run_as('authenticated', owner1, $q$ UPDATE public.plan_settings SET value = 'true'::jsonb $q$) = 'ERR:42501');
  PERFORM testh.expect('G13 Super Admin pun tidak menulis langsung (jalur tulis hanya RPC TP-2)', testh.run_as('authenticated', sup,
    $q$ UPDATE public.tenant_subscriptions SET note = 'x' $q$) = 'ERR:42501'
    AND testh.run_as('authenticated', sup, $q$ UPDATE public.plan_settings SET value = 'true'::jsonb $q$) = 'ERR:42501');
END $$;

-- H. Buku pembayaran append-only ----------------------------------------------------------------------------------------------
DO $$
DECLARE pid text := 'dddddddd-0000-0000-0000-000000000001';
BEGIN
  PERFORM testh.expect('H1 ubah nominal ditolak', testh.run_as('postgres', NULL, format('UPDATE public.subscription_payments SET amount_idr = 1 WHERE id = %L', pid)) = 'ERR:42501');
  PERFORM testh.expect('H2 ubah catatan ditolak', testh.run_as('postgres', NULL, format('UPDATE public.subscription_payments SET reference_note = ''x'' WHERE id = %L', pid)) = 'ERR:42501');
  PERFORM testh.expect('H3 isi alasan tanpa void ditolak', testh.run_as('postgres', NULL, format('UPDATE public.subscription_payments SET void_reason = ''x'' WHERE id = %L', pid)) = 'ERR:42501');
  PERFORM testh.expect('H4 void tanpa alasan ditolak', testh.run_as('postgres', NULL, format('UPDATE public.subscription_payments SET voided_at = now() WHERE id = %L', pid)) = 'ERR:42501');
  PERFORM testh.expect('H5 void dengan alasan kosong ditolak', testh.run_as('postgres', NULL, format('UPDATE public.subscription_payments SET voided_at = now(), void_reason = ''  '' WHERE id = %L', pid)) = 'ERR:42501');
  PERFORM testh.expect('H6 void sambil mengubah nominal ditolak', testh.run_as('postgres', NULL, format('UPDATE public.subscription_payments SET voided_at = now(), void_reason = ''salah catat'', amount_idr = 5 WHERE id = %L', pid)) = 'ERR:42501');
  PERFORM testh.expect('H7 void yang sah diterima', testh.run_as('postgres', NULL, format('UPDATE public.subscription_payments SET voided_at = now(), void_reason = ''salah catat'' WHERE id = %L', pid)) = 'OK:1');
  PERFORM testh.expect('H8 void kedua kali ditolak', testh.run_as('postgres', NULL, format('UPDATE public.subscription_payments SET void_reason = ''ganti alasan'' WHERE id = %L', pid)) = 'ERR:42501');
  PERFORM testh.expect('H9 nominal nol ditolak', testh.run_as('postgres', NULL,
    $q$ INSERT INTO public.subscription_payments(tenant_id, amount_idr, paid_at, period_start, period_end, method) VALUES ('aaaaaaaa-0000-0000-0000-000000000001', 0, current_date, current_date, current_date + 30, 'CASH') $q$) = 'ERR:23514');
  PERFORM testh.expect('H10 periode kosong ditolak', testh.run_as('postgres', NULL,
    $q$ INSERT INTO public.subscription_payments(tenant_id, amount_idr, paid_at, period_start, period_end, method) VALUES ('aaaaaaaa-0000-0000-0000-000000000001', 100, current_date, current_date, current_date, 'CASH') $q$) = 'ERR:23514');
  PERFORM testh.expect('H11 metode tidak dikenal ditolak', testh.run_as('postgres', NULL,
    $q$ INSERT INTO public.subscription_payments(tenant_id, amount_idr, paid_at, period_start, period_end, method) VALUES ('aaaaaaaa-0000-0000-0000-000000000001', 100, current_date, current_date, current_date + 30, 'BITCOIN') $q$) = 'ERR:23514');
END $$;

-- I. Netralitas: tabel lama tidak disentuh ---------------------------------------------------------------------------------------
DO $$ BEGIN
  PERFORM testh.expect('I1 tidak ada trigger pada tabel lama', NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE NOT tgisinternal AND tgrelid IN ('public.tenants'::regclass, 'public.users'::regclass, 'public.branches'::regclass,
      'public.recipes'::regclass, 'public.materials'::regclass, 'public.pos_orders'::regclass)));
  PERFORM testh.expect('I2 satu-satunya trigger buatan adalah pelindung buku pembayaran', (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal) = 1);
END $$;

-- J. Jalur hapus tenant (delete_tenant_permanently menghapus setiap tabel ber-tenant_id dengan DELETE ... WHERE tenant_id = $1,
-- lalu menghapus baris tenants). Buku pembayaran tidak boleh memblokir DELETE oleh pemilik fungsi; klien dicegah lewat REVOKE (G).
DO $$
DECLARE t5 uuid := 'aaaaaaaa-0000-0000-0000-000000000005'; r text;
BEGIN
  INSERT INTO public.tenants(id, name, company_name, status, plan_type) VALUES (t5, 't5', 'Tenant Lima', 'active', 'LANGKAH_AWAL');
  INSERT INTO public.tenant_subscriptions(tenant_id, plan_code, state) VALUES (t5, 'RESTO', 'ACTIVE');
  INSERT INTO public.subscription_payments(tenant_id, amount_idr, paid_at, period_start, period_end, method)
    VALUES (t5, 199000, current_date, current_date, current_date + 30, 'CASH');
  PERFORM testh.expect('J1 DELETE per tenant_id pada buku pembayaran oleh pemilik diterima', testh.run_as('postgres', NULL,
    format('DELETE FROM public.subscription_payments WHERE tenant_id = %L', t5)) = 'OK:1');
  PERFORM testh.expect('J2 DELETE per tenant_id pada langganan oleh pemilik diterima', testh.run_as('postgres', NULL,
    format('DELETE FROM public.tenant_subscriptions WHERE tenant_id = %L', t5)) = 'OK:1');
  INSERT INTO public.tenant_subscriptions(tenant_id, plan_code, state) VALUES (t5, 'RESTO', 'ACTIVE');
  INSERT INTO public.subscription_payments(tenant_id, amount_idr, paid_at, period_start, period_end, method)
    VALUES (t5, 199000, current_date, current_date, current_date + 30, 'CASH');
  r := testh.run_as('postgres', NULL, format('DELETE FROM public.tenants WHERE id = %L', t5));
  PERFORM testh.expect('J3a menghapus tenant oleh pemilik diterima (hasil: ' || r || ')', r = 'OK:1');
  PERFORM testh.expect('J3b langganan ikut terhapus (cascade)', NOT EXISTS (SELECT 1 FROM public.tenant_subscriptions WHERE tenant_id = t5));
  PERFORM testh.expect('J3c pembayaran ikut terhapus (cascade)', NOT EXISTS (SELECT 1 FROM public.subscription_payments WHERE tenant_id = t5));
END $$;
