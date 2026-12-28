-- TP-1 (FR-P1, FR-P2, FR-P3 skema, FR-P9, FR-P10 saklar): katalog paket, langganan, buku pembayaran, pengaturan paket.
-- Migrasi ini NETRAL: hanya menambah objek baru, mengisi seed, dan memindahkan tenant yang ada ke paket CUSTOM tanpa batas.
-- Tidak ada trigger penolak, tidak ada perubahan pada tabel yang sudah ada (termasuk tenants.plan_type), dan saklar
-- plan_settings.enforcement_enabled bernilai false. Penegakan batas dikerjakan di TP-3.
-- Hak akses: tabel baru di skema public otomatis diberi hak penuh ke anon dan authenticated (default ACL Supabase),
-- jadi setiap tabel di-REVOKE secara eksplisit lalu hanya diberi SELECT; semua penulisan lewat RPC TP-2 (pelajaran PX-16).
-- Fungsi bantu internal tidak dapat dieksekusi anon dan authenticated; TP-3 akan memanggilnya dari fungsi SECURITY DEFINER.
-- Rollback: supabase/rollback/20261227000000_rollback_plans_catalog_and_subscriptions.sql

-- 1. Katalog paket ---------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_plans (
  code text PRIMARY KEY,
  name text NOT NULL,
  sort_order integer NOT NULL,
  price_idr integer CHECK (price_idr IS NULL OR price_idr >= 0),
  is_public boolean NOT NULL DEFAULT true,
  max_branches integer CHECK (max_branches IS NULL OR max_branches >= 0),
  max_active_users integer CHECK (max_active_users IS NULL OR max_active_users >= 0),
  max_recipes integer CHECK (max_recipes IS NULL OR max_recipes >= 0),
  max_materials integer CHECK (max_materials IS NULL OR max_materials >= 0),
  max_pos_orders_per_day integer CHECK (max_pos_orders_per_day IS NULL OR max_pos_orders_per_day >= 0),
  pos_soft_buffer_pct integer NOT NULL DEFAULT 10 CHECK (pos_soft_buffer_pct BETWEEN 0 AND 100),
  features jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(features) = 'object')
);

INSERT INTO public.subscription_plans
  (code, name, sort_order, price_idr, is_public, max_branches, max_active_users, max_recipes, max_materials, max_pos_orders_per_day, pos_soft_buffer_pct, features)
VALUES
  ('UMKM',   'UMKM',   10, 50000,  true, 1, 3,  100, 300,  150,  10, '{"central_ibt": false, "po_flow": false}'::jsonb),
  ('RESTO',  'Resto',  20, 199000, true, 3, 15, 500, 1500, 1500, 10, '{"central_ibt": true, "po_flow": true}'::jsonb),
  ('CUSTOM', 'Custom', 30, NULL,   true, NULL, NULL, NULL, NULL, NULL, 10, '{"central_ibt": true, "po_flow": true}'::jsonb)
ON CONFLICT (code) DO NOTHING;

-- 2. Langganan per tenant ----------------------------------------------------------------------------------------------
-- Status yang disimpan hanya TRIAL atau ACTIVE; GRACE dan SUSPENDED dihitung (bv2_tenant_effective_state).
CREATE TABLE IF NOT EXISTS public.tenant_subscriptions (
  tenant_id uuid PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  plan_code text NOT NULL REFERENCES public.subscription_plans(code),
  state text NOT NULL CHECK (state IN ('TRIAL', 'ACTIVE')),
  trial_ends_at timestamptz,
  period_start date,
  period_end date,
  grace_days integer NOT NULL DEFAULT 7 CHECK (grace_days BETWEEN 0 AND 60),
  limit_overrides jsonb NOT NULL DEFAULT '{}'::jsonb,
  legacy_plan_type text,
  note text,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tenant_subscriptions_trial_chk CHECK (state <> 'TRIAL' OR trial_ends_at IS NOT NULL),
  CONSTRAINT tenant_subscriptions_period_chk CHECK (period_start IS NULL OR period_end IS NULL OR period_end >= period_start),
  CONSTRAINT tenant_subscriptions_overrides_chk CHECK (
    jsonb_typeof(limit_overrides) = 'object'
    AND (limit_overrides - ARRAY['max_branches','max_active_users','max_recipes','max_materials','max_pos_orders_per_day','pos_soft_buffer_pct','features']) = '{}'::jsonb
  )
);

-- 3. Buku pembayaran manual (append-only; koreksi lewat void) ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  amount_idr integer NOT NULL CHECK (amount_idr > 0),
  paid_at date NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  method text NOT NULL CHECK (method IN ('TRANSFER', 'QRIS', 'CASH', 'OTHER')),
  reference_note text,
  recorded_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz,
  void_reason text,
  CONSTRAINT subscription_payments_period_chk CHECK (period_end > period_start)
);
CREATE INDEX IF NOT EXISTS subscription_payments_tenant_paid_idx ON public.subscription_payments (tenant_id, paid_at DESC);

CREATE OR REPLACE FUNCTION public.bv2_subscription_payments_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  -- Satu-satunya perubahan yang diizinkan: menandai void (sekali) dengan alasan; kolom lain tidak boleh berubah.
  IF OLD.voided_at IS NULL
     AND NEW.voided_at IS NOT NULL
     AND COALESCE(btrim(NEW.void_reason), '') <> ''
     AND (NEW.id, NEW.tenant_id, NEW.amount_idr, NEW.paid_at, NEW.period_start, NEW.period_end, NEW.method, NEW.reference_note, NEW.recorded_by, NEW.created_at)
         IS NOT DISTINCT FROM
         (OLD.id, OLD.tenant_id, OLD.amount_idr, OLD.paid_at, OLD.period_start, OLD.period_end, OLD.method, OLD.reference_note, OLD.recorded_by, OLD.created_at)
  THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Buku pembayaran bersifat append-only: hanya void dengan alasan yang diperbolehkan.'
    USING ERRCODE = '42501';
END;
$function$;

DROP TRIGGER IF EXISTS bv2_subscription_payments_guard_trg ON public.subscription_payments;
CREATE TRIGGER bv2_subscription_payments_guard_trg
  BEFORE UPDATE ON public.subscription_payments
  FOR EACH ROW EXECUTE FUNCTION public.bv2_subscription_payments_guard();

-- 4. Pengaturan paket (saklar penegakan) --------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.plan_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.plan_settings (key, value) VALUES ('enforcement_enabled', 'false'::jsonb) ON CONFLICT (key) DO NOTHING;

-- 5. Hak akses dan RLS -----------------------------------------------------------------------------------------------------
ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plan_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.subscription_plans, public.tenant_subscriptions, public.subscription_payments, public.plan_settings
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.subscription_plans, public.tenant_subscriptions, public.subscription_payments, public.plan_settings
  TO authenticated;

DROP POLICY IF EXISTS plans_select_authenticated ON public.subscription_plans;
CREATE POLICY plans_select_authenticated ON public.subscription_plans
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS tenant_subscriptions_select_scope ON public.tenant_subscriptions;
CREATE POLICY tenant_subscriptions_select_scope ON public.tenant_subscriptions
  FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (tenant_id = public.bv2_auth_tenant_id()
        AND lower(COALESCE(public.bv2_auth_role(), '')) = ANY (ARRAY['owner', 'admin / owner', 'admin  owner', 'admin']))
  );

DROP POLICY IF EXISTS subscription_payments_select_superadmin ON public.subscription_payments;
CREATE POLICY subscription_payments_select_superadmin ON public.subscription_payments
  FOR SELECT TO authenticated USING (public.is_super_admin());

DROP POLICY IF EXISTS plan_settings_select_superadmin ON public.plan_settings;
CREATE POLICY plan_settings_select_superadmin ON public.plan_settings
  FOR SELECT TO authenticated USING (public.is_super_admin());

-- 6. Fungsi ----------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.bv2_plan_enforcement_enabled()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT COALESCE((SELECT value = 'true'::jsonb FROM public.plan_settings WHERE key = 'enforcement_enabled'), false)
$function$;

-- Satu-satunya definisi "pemakaian" per sumber batas (dipakai tampilan Owner sekarang dan trigger TP-3 nanti).
CREATE OR REPLACE FUNCTION public.bv2_plan_usage(p_tenant uuid, p_resource text)
 RETURNS bigint
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_start timestamptz;
  v_n bigint;
BEGIN
  IF p_resource = 'branches' THEN
    SELECT count(*) INTO v_n FROM public.branches WHERE tenant_id = p_tenant AND is_active IS TRUE;
  ELSIF p_resource = 'users' THEN
    SELECT count(*) INTO v_n FROM public.users WHERE tenant_id = p_tenant AND is_active IS TRUE;
  ELSIF p_resource = 'recipes' THEN
    SELECT count(DISTINCT lower(btrim(menu_name))) INTO v_n FROM public.recipes WHERE tenant_id = p_tenant AND deleted_at IS NULL;
  ELSIF p_resource = 'materials' THEN
    SELECT count(DISTINCT lower(btrim(name))) INTO v_n FROM public.materials WHERE tenant_id = p_tenant AND is_active IS TRUE;
  ELSIF p_resource = 'pos_orders' THEN
    v_start := ((now() AT TIME ZONE 'Asia/Jakarta')::date)::timestamp AT TIME ZONE 'Asia/Jakarta';
    SELECT count(*) INTO v_n FROM public.pos_orders
      WHERE tenant_id = p_tenant AND created_at >= v_start AND created_at < v_start + interval '1 day';
  ELSE
    RAISE EXCEPTION 'Sumber batas tidak dikenal: %', p_resource USING ERRCODE = '22023';
  END IF;
  RETURN v_n;
END;
$function$;

-- Status efektif dihitung dari tanggal (tanpa cron). Tenant tanpa baris langganan diperlakukan seperti sebelum fitur ini (ACTIVE).
-- tenants.status dibandingkan persis dengan 'active', sama seperti gerbang login (api.js).
CREATE OR REPLACE FUNCTION public.bv2_tenant_effective_state(p_tenant uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_status text;
  s public.tenant_subscriptions%ROWTYPE;
  v_today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
BEGIN
  SELECT status INTO v_status FROM public.tenants WHERE id = p_tenant;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF v_status IS DISTINCT FROM 'active' THEN RETURN 'SUSPENDED'; END IF;

  SELECT * INTO s FROM public.tenant_subscriptions WHERE tenant_id = p_tenant;
  IF NOT FOUND THEN RETURN 'ACTIVE'; END IF;

  IF s.state = 'TRIAL' THEN
    IF now() <= s.trial_ends_at THEN RETURN 'TRIAL'; END IF;
    RETURN 'SUSPENDED';
  END IF;

  IF s.period_end IS NULL OR v_today <= s.period_end THEN RETURN 'ACTIVE'; END IF;
  IF v_today <= s.period_end + s.grace_days THEN RETURN 'GRACE'; END IF;
  RETURN 'SUSPENDED';
END;
$function$;

-- Batas efektif: nilai paket ditimpa limit_overrides (kunci ada dengan nilai JSON null = tak terbatas).
-- Tenant tanpa baris langganan: tak terbatas dan semua fitur menyala (perilaku sebelum fitur ini).
CREATE OR REPLACE FUNCTION public.bv2_tenant_limits(p_tenant uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  s public.tenant_subscriptions%ROWTYPE;
  p public.subscription_plans%ROWTYPE;
BEGIN
  SELECT * INTO s FROM public.tenant_subscriptions WHERE tenant_id = p_tenant;
  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'max_branches', NULL::integer, 'max_active_users', NULL::integer, 'max_recipes', NULL::integer,
      'max_materials', NULL::integer, 'max_pos_orders_per_day', NULL::integer, 'pos_soft_buffer_pct', 10,
      'features', jsonb_build_object('central_ibt', true, 'po_flow', true));
  END IF;
  SELECT * INTO p FROM public.subscription_plans WHERE code = s.plan_code;
  RETURN jsonb_build_object(
    'max_branches', p.max_branches, 'max_active_users', p.max_active_users, 'max_recipes', p.max_recipes,
    'max_materials', p.max_materials, 'max_pos_orders_per_day', p.max_pos_orders_per_day,
    'pos_soft_buffer_pct', p.pos_soft_buffer_pct, 'features', p.features
  ) || s.limit_overrides;
END;
$function$;

-- Untuk klien. Semua role tenant mendapat paket, status, batas, dan fitur; Owner dan Super Admin juga mendapat masa berlaku,
-- pemakaian, dan daftar over_limit.
CREATE OR REPLACE FUNCTION public.get_my_entitlements_v1()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_tenant uuid;
  v_super boolean;
  v_owner boolean;
  v_today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  v_limits jsonb;
  s public.tenant_subscriptions%ROWTYPE;
  v_has boolean;
  v_plan_name text;
  v_result jsonb;
  v_usage jsonb := '{}'::jsonb;
  v_over jsonb := '[]'::jsonb;
  v_n bigint;
  v_days integer;
  r record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH: Sesi pengguna tidak ditemukan.';
  END IF;
  v_super := public.is_super_admin();
  v_tenant := public.bv2_auth_tenant_id();

  IF v_tenant IS NULL THEN
    IF NOT v_super THEN
      RAISE EXCEPTION 'AUTH: Akun tidak terhubung ke tenant.';
    END IF;
    v_limits := public.bv2_tenant_limits(NULL);
    RETURN jsonb_build_object(
      'superadmin', true, 'has_subscription', false, 'state', 'ACTIVE',
      'limits', v_limits - 'features', 'features', v_limits -> 'features',
      'enforcement_enabled', public.bv2_plan_enforcement_enabled());
  END IF;

  v_owner := lower(COALESCE(public.bv2_auth_role(), '')) = ANY (ARRAY['owner', 'admin / owner', 'admin  owner', 'admin']);
  SELECT * INTO s FROM public.tenant_subscriptions WHERE tenant_id = v_tenant;
  v_has := FOUND;
  IF v_has THEN SELECT name INTO v_plan_name FROM public.subscription_plans WHERE code = s.plan_code; END IF;
  v_limits := public.bv2_tenant_limits(v_tenant);

  v_result := jsonb_build_object(
    'has_subscription', v_has,
    'plan_code', CASE WHEN v_has THEN s.plan_code END,
    'plan_name', v_plan_name,
    'state', public.bv2_tenant_effective_state(v_tenant),
    'stored_state', CASE WHEN v_has THEN s.state END,
    'limits', v_limits - 'features',
    'features', v_limits -> 'features',
    'enforcement_enabled', public.bv2_plan_enforcement_enabled());

  IF v_owner OR v_super THEN
    FOR r IN SELECT * FROM (VALUES
      ('branches', 'branches', 'max_branches'),
      ('users', 'users', 'max_active_users'),
      ('recipes', 'recipes', 'max_recipes'),
      ('materials', 'materials', 'max_materials'),
      ('pos_orders', 'pos_orders_today', 'max_pos_orders_per_day')
    ) AS x(resource, usage_key, limit_key)
    LOOP
      v_n := public.bv2_plan_usage(v_tenant, r.resource);
      v_usage := v_usage || jsonb_build_object(r.usage_key, v_n);
      IF jsonb_typeof(v_limits -> r.limit_key) = 'number' AND v_n > (v_limits ->> r.limit_key)::bigint THEN
        v_over := v_over || jsonb_build_array(jsonb_build_object(
          'resource', r.resource, 'limit', (v_limits ->> r.limit_key)::bigint, 'current', v_n));
      END IF;
    END LOOP;

    v_days := CASE
      WHEN v_has AND s.state = 'TRIAL' THEN (s.trial_ends_at AT TIME ZONE 'Asia/Jakarta')::date - v_today
      WHEN v_has AND s.period_end IS NOT NULL THEN s.period_end - v_today
    END;
    v_result := v_result || jsonb_build_object(
      'period_end', CASE WHEN v_has THEN s.period_end END,
      'trial_ends_at', CASE WHEN v_has THEN s.trial_ends_at END,
      'grace_days', CASE WHEN v_has THEN s.grace_days END,
      'days_left', v_days,
      'usage', v_usage,
      'over_limit', v_over);
  END IF;
  RETURN v_result;
END;
$function$;

REVOKE ALL ON FUNCTION
  public.bv2_subscription_payments_guard(),
  public.bv2_plan_enforcement_enabled(),
  public.bv2_plan_usage(uuid, text),
  public.bv2_tenant_effective_state(uuid),
  public.bv2_tenant_limits(uuid),
  public.get_my_entitlements_v1()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_entitlements_v1() TO authenticated;

-- 7. Backfill netral: setiap tenant yang ada menjadi CUSTOM, ACTIVE, tanpa batas, tanpa akhir periode -----------------------
-- tenants.plan_type TIDAK diubah di sini (panel Superadmin masih menampilkannya); sinkronisasinya dilakukan RPC TP-2.
INSERT INTO public.tenant_subscriptions (tenant_id, plan_code, state, legacy_plan_type, note)
SELECT t.id, 'CUSTOM', 'ACTIVE', t.plan_type, 'grandfathered TP-1: tanpa batas, tanpa akhir periode'
FROM public.tenants t
ON CONFLICT (tenant_id) DO NOTHING;
