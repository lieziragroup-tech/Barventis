-- TP-2 (FR-P6, FR-P10 saklar): RPC Superadmin untuk paket, pembayaran manual, override batas Custom, dan saklar penegakan.
-- Tidak ada perubahan perilaku untuk tenant: hanya menambah fungsi dan satu CHECK pada tenant_subscriptions (tabel TP-1).
-- Semua penulisan langganan hanya lewat RPC ini; tabel TP-1 tidak punya hak tulis untuk klien.
-- Setiap RPC: SECURITY DEFINER, SET search_path TO 'public','pg_temp', pemeriksaan is_super_admin() sebagai pernyataan pertama
-- (42501 bila bukan Super Admin), EXECUTE dicabut dari PUBLIC dan anon lalu diberikan ke authenticated (pola approve_tenant_reset).
-- Empat RPC berbasis tenant menulis tepat satu baris audit_logs. set_plan_setting_v1 TIDAK menulis audit_logs karena
-- audit_logs.tenant_id NOT NULL sedangkan saklar bersifat global (temuan PL-12); jejaknya adalah plan_settings.updated_by/updated_at
-- ditambah nilai lama dan baru pada hasil RPC.
-- Rollback: supabase/rollback/20261227000100_rollback_plans_superadmin_rpcs.sql

-- 1. Invarian: override batas hanya boleh ada pada paket CUSTOM (beralih dari CUSTOM mengosongkan override). ---------------
ALTER TABLE public.tenant_subscriptions DROP CONSTRAINT IF EXISTS tenant_subscriptions_overrides_plan_chk;
ALTER TABLE public.tenant_subscriptions ADD CONSTRAINT tenant_subscriptions_overrides_plan_chk
  CHECK (plan_code = 'CUSTOM' OR limit_overrides = '{}'::jsonb);

-- 2. Pembantu internal: satu baris audit_logs per aksi. ----------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.bv2_plan_write_audit(
  p_tenant uuid, p_action text, p_description text, p_table text, p_target text, p_details jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  INSERT INTO public.audit_logs (tenant_id, user_id, actor_name, action, description, table_name, target_entity, target_id, details, is_system)
  VALUES (p_tenant, v_uid, (SELECT left(u.name::text, 100) FROM public.users u WHERE u.id = v_uid),
          p_action, p_description, p_table, p_table, p_target, p_details, false);
END;
$function$;

-- 3. set_tenant_plan_v1: menyetel paket dan status (TRIAL atau ACTIVE) satu tenant; menyinkronkan tenants.plan_type. ----------
-- TRIAL tanpa p_trial_ends_at berarti 14 hari dari sekarang (D-P4). ACTIVE tanpa p_period_end berarti tanpa akhir periode.
-- Pindah dari CUSTOM mengosongkan limit_overrides. Turun paket tidak menghapus data apa pun (penegakan hanya menolak penambahan, TP-3).
CREATE OR REPLACE FUNCTION public.set_tenant_plan_v1(
  p_tenant uuid, p_plan text, p_state text,
  p_trial_ends_at timestamptz DEFAULT NULL, p_period_end date DEFAULT NULL, p_note text DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  v_tenant public.tenants%ROWTYPE;
  v_old public.tenant_subscriptions%ROWTYPE;
  v_had boolean;
  v_new public.tenant_subscriptions%ROWTYPE;
  v_trial timestamptz;
  v_pstart date;
  v_pend date;
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'AUTH: Hanya Super Admin yang dapat mengelola langganan.' USING ERRCODE = '42501';
  END IF;
  IF p_tenant IS NULL THEN
    RAISE EXCEPTION 'Tenant wajib diisi.' USING ERRCODE = '22023';
  END IF;
  IF p_state IS NULL OR p_state NOT IN ('TRIAL', 'ACTIVE') THEN
    RAISE EXCEPTION 'Status langganan harus TRIAL atau ACTIVE.' USING ERRCODE = '22023';
  END IF;
  IF p_plan IS NULL OR NOT EXISTS (SELECT 1 FROM public.subscription_plans WHERE code = p_plan) THEN
    RAISE EXCEPTION 'Paket % tidak ada di katalog.', p_plan USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_tenant FROM public.tenants WHERE id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tenant tidak ditemukan.' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_old FROM public.tenant_subscriptions WHERE tenant_id = p_tenant;
  v_had := FOUND;

  IF p_state = 'TRIAL' THEN
    IF p_period_end IS NOT NULL THEN
      RAISE EXCEPTION 'Uji coba tidak memakai akhir periode.' USING ERRCODE = '22023';
    END IF;
    v_trial := COALESCE(p_trial_ends_at, now() + interval '14 days');
    v_pstart := NULL;
    v_pend := NULL;
  ELSE
    IF p_trial_ends_at IS NOT NULL THEN
      RAISE EXCEPTION 'Status ACTIVE tidak memakai akhir uji coba.' USING ERRCODE = '22023';
    END IF;
    v_trial := NULL;
    IF p_period_end IS NULL THEN
      v_pstart := NULL;
      v_pend := NULL;
    ELSE
      v_pend := p_period_end;
      v_pstart := LEAST(COALESCE(v_old.period_start, v_today), p_period_end);
    END IF;
  END IF;

  INSERT INTO public.tenant_subscriptions
    (tenant_id, plan_code, state, trial_ends_at, period_start, period_end, limit_overrides, note, updated_by, updated_at)
  VALUES
    (p_tenant, p_plan, p_state, v_trial, v_pstart, v_pend, '{}'::jsonb, NULLIF(btrim(COALESCE(p_note, '')), ''), auth.uid(), now())
  ON CONFLICT (tenant_id) DO UPDATE SET
    plan_code = EXCLUDED.plan_code,
    state = EXCLUDED.state,
    trial_ends_at = EXCLUDED.trial_ends_at,
    period_start = EXCLUDED.period_start,
    period_end = EXCLUDED.period_end,
    limit_overrides = CASE WHEN EXCLUDED.plan_code = 'CUSTOM' THEN public.tenant_subscriptions.limit_overrides ELSE '{}'::jsonb END,
    note = EXCLUDED.note,
    updated_by = EXCLUDED.updated_by,
    updated_at = EXCLUDED.updated_at;

  UPDATE public.tenants SET plan_type = p_plan, updated_at = now() WHERE id = p_tenant;

  SELECT * INTO v_new FROM public.tenant_subscriptions WHERE tenant_id = p_tenant;
  PERFORM public.bv2_plan_write_audit(
    p_tenant, 'SET_TENANT_PLAN',
    format('Paket tenant %s (@%s) disetel ke %s (%s) oleh Superadmin.', v_tenant.company_name, v_tenant.name, p_plan, p_state),
    'tenant_subscriptions', p_tenant::text,
    jsonb_build_object('before', CASE WHEN v_had THEN to_jsonb(v_old) END, 'after', to_jsonb(v_new)));

  RETURN jsonb_build_object(
    'tenant_id', p_tenant, 'plan_code', v_new.plan_code, 'state', v_new.state,
    'effective_state', public.bv2_tenant_effective_state(p_tenant),
    'trial_ends_at', v_new.trial_ends_at, 'period_start', v_new.period_start, 'period_end', v_new.period_end,
    'limit_overrides', v_new.limit_overrides);
END;
$function$;

-- 4. record_subscription_payment_v1: mencatat pembayaran manual dan memperpanjang periode. ------------------------------------
-- Periode baru mulai dari max(period_end aktif, hari ini WIB) dan panjangnya p_months bulan kalender (akhir bulan dipangkas
-- ke hari terakhir bulan tujuan, perilaku date + interval PostgreSQL). Status menjadi ACTIVE dan akhir uji coba dikosongkan.
-- Pembayaran identik (tenant, nominal, tanggal, metode, referensi) dalam 2 menit terakhir ditolak sebagai klik ganda.
CREATE OR REPLACE FUNCTION public.record_subscription_payment_v1(
  p_tenant uuid, p_amount integer, p_paid_at date, p_months integer, p_method text, p_reference text DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
  v_tenant public.tenants%ROWTYPE;
  s public.tenant_subscriptions%ROWTYPE;
  v_ref text := NULLIF(btrim(COALESCE(p_reference, '')), '');
  v_start date;
  v_end date;
  v_id uuid;
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'AUTH: Hanya Super Admin yang dapat mengelola langganan.' USING ERRCODE = '42501';
  END IF;
  IF p_tenant IS NULL THEN
    RAISE EXCEPTION 'Tenant wajib diisi.' USING ERRCODE = '22023';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Nominal pembayaran harus lebih dari 0.' USING ERRCODE = '22023';
  END IF;
  IF p_months IS NULL OR p_months < 1 OR p_months > 36 THEN
    RAISE EXCEPTION 'Jumlah bulan harus 1 sampai 36.' USING ERRCODE = '22023';
  END IF;
  IF p_method IS NULL OR p_method NOT IN ('TRANSFER', 'QRIS', 'CASH', 'OTHER') THEN
    RAISE EXCEPTION 'Metode pembayaran harus TRANSFER, QRIS, CASH, atau OTHER.' USING ERRCODE = '22023';
  END IF;
  IF p_paid_at IS NULL OR p_paid_at > v_today THEN
    RAISE EXCEPTION 'Tanggal bayar wajib diisi dan tidak boleh di masa depan.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_tenant FROM public.tenants WHERE id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tenant tidak ditemukan.' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO s FROM public.tenant_subscriptions WHERE tenant_id = p_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tenant belum punya langganan. Setel paket terlebih dahulu.' USING ERRCODE = '55000';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.subscription_payments
    WHERE tenant_id = p_tenant AND voided_at IS NULL AND amount_idr = p_amount AND paid_at = p_paid_at
      AND method = p_method AND reference_note IS NOT DISTINCT FROM v_ref AND created_at > now() - interval '2 minutes'
  ) THEN
    RAISE EXCEPTION 'Pembayaran identik baru saja dicatat.' USING ERRCODE = '23505';
  END IF;

  v_start := GREATEST(COALESCE(CASE WHEN s.state = 'ACTIVE' THEN s.period_end END, v_today), v_today);
  v_end := (v_start + make_interval(months => p_months))::date;

  INSERT INTO public.subscription_payments (tenant_id, amount_idr, paid_at, period_start, period_end, method, reference_note, recorded_by)
  VALUES (p_tenant, p_amount, p_paid_at, v_start, v_end, p_method, v_ref, auth.uid())
  RETURNING id INTO v_id;

  UPDATE public.tenant_subscriptions
     SET state = 'ACTIVE', trial_ends_at = NULL, period_start = v_start, period_end = v_end, updated_by = auth.uid(), updated_at = now()
   WHERE tenant_id = p_tenant;

  PERFORM public.bv2_plan_write_audit(
    p_tenant, 'RECORD_SUBSCRIPTION_PAYMENT',
    format('Pembayaran Rp%s (%s bulan, %s) untuk tenant %s (@%s) dicatat oleh Superadmin.', p_amount, p_months, p_method, v_tenant.company_name, v_tenant.name),
    'subscription_payments', v_id::text,
    jsonb_build_object('payment_id', v_id, 'amount_idr', p_amount, 'paid_at', p_paid_at, 'months', p_months, 'method', p_method,
      'period_start', v_start, 'period_end', v_end, 'previous_period_end', s.period_end, 'previous_state', s.state));

  RETURN jsonb_build_object(
    'payment_id', v_id, 'tenant_id', p_tenant, 'state', 'ACTIVE',
    'effective_state', public.bv2_tenant_effective_state(p_tenant), 'period_start', v_start, 'period_end', v_end);
END;
$function$;

-- 5. void_subscription_payment_v1: membatalkan satu pembayaran (sekali, dengan alasan) dan memulihkan akhir periode. -----------
-- Akhir periode dihitung ulang hanya bila pembayaran yang dibatalkan adalah penentu akhir periode berjalan (period_end pembayaran
-- >= period_end langganan): akhir periode menjadi period_end terbesar dari pembayaran lain yang masih berlaku, atau, bila tidak ada,
-- period_start pembayaran yang dibatalkan (titik sebelum pembayaran itu). Perubahan manual yang lebih panjang tidak disentuh.
-- Status tersimpan tetap ACTIVE; status efektif mengikuti tanggal (GRACE atau SUSPENDED bila akhir periode sudah lewat).
CREATE OR REPLACE FUNCTION public.void_subscription_payment_v1(p_payment uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_reason text := btrim(COALESCE(p_reason, ''));
  v_tid uuid;
  v_tenant public.tenants%ROWTYPE;
  v_pay public.subscription_payments%ROWTYPE;
  s public.tenant_subscriptions%ROWTYPE;
  v_new_end date;
  v_end_after date;
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'AUTH: Hanya Super Admin yang dapat mengelola langganan.' USING ERRCODE = '42501';
  END IF;
  IF v_reason = '' THEN
    RAISE EXCEPTION 'Alasan void wajib diisi.' USING ERRCODE = '22023';
  END IF;
  IF p_payment IS NULL THEN
    RAISE EXCEPTION 'Pembayaran wajib diisi.' USING ERRCODE = '22023';
  END IF;

  SELECT tenant_id INTO v_tid FROM public.subscription_payments WHERE id = p_payment;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pembayaran tidak ditemukan.' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_tenant FROM public.tenants WHERE id = v_tid FOR UPDATE;
  SELECT * INTO v_pay FROM public.subscription_payments WHERE id = p_payment FOR UPDATE;
  IF v_pay.voided_at IS NOT NULL THEN
    RAISE EXCEPTION 'Pembayaran sudah di-void.' USING ERRCODE = '55000';
  END IF;

  UPDATE public.subscription_payments SET voided_at = now(), void_reason = v_reason WHERE id = p_payment;

  SELECT * INTO s FROM public.tenant_subscriptions WHERE tenant_id = v_tid;
  IF FOUND AND s.period_end IS NOT NULL AND v_pay.period_end >= s.period_end THEN
    SELECT max(period_end) INTO v_new_end FROM public.subscription_payments WHERE tenant_id = v_tid AND voided_at IS NULL;
    v_new_end := COALESCE(v_new_end, v_pay.period_start);
    UPDATE public.tenant_subscriptions
       SET period_end = v_new_end, period_start = LEAST(period_start, v_new_end), updated_by = auth.uid(), updated_at = now()
     WHERE tenant_id = v_tid;
  END IF;
  SELECT period_end INTO v_end_after FROM public.tenant_subscriptions WHERE tenant_id = v_tid;

  PERFORM public.bv2_plan_write_audit(
    v_tid, 'VOID_SUBSCRIPTION_PAYMENT',
    format('Pembayaran Rp%s tenant %s (@%s) dibatalkan oleh Superadmin: %s', v_pay.amount_idr, v_tenant.company_name, v_tenant.name, v_reason),
    'subscription_payments', p_payment::text,
    jsonb_build_object('payment_id', p_payment, 'amount_idr', v_pay.amount_idr, 'reason', v_reason,
      'payment_period_start', v_pay.period_start, 'payment_period_end', v_pay.period_end,
      'period_end_before', s.period_end, 'period_end_after', v_end_after));

  RETURN jsonb_build_object(
    'payment_id', p_payment, 'tenant_id', v_tid, 'period_end', v_end_after,
    'effective_state', public.bv2_tenant_effective_state(v_tid));
END;
$function$;

-- 6. set_limit_overrides_v1: mengganti seluruh override batas satu tenant CUSTOM ('{}' mengosongkan). --------------------------
-- Kunci batas: bilangan bulat >= 0 atau null (tanpa batas). pos_soft_buffer_pct: bilangan bulat 0..100. features: objek lengkap
-- {central_ibt, po_flow} bernilai boolean (penggabungan di bv2_tenant_limits dangkal, jadi objek parsial akan menghilangkan kunci).
-- Angka dinormalkan menjadi bilangan bulat kanonik (1.0 disimpan 1) karena pembaca memakai ->> lalu ::bigint.
CREATE OR REPLACE FUNCTION public.set_limit_overrides_v1(p_tenant uuid, p_overrides jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_tenant public.tenants%ROWTYPE;
  s public.tenant_subscriptions%ROWTYPE;
  v_clean jsonb := '{}'::jsonb;
  v_key text;
  v_val jsonb;
  v_num numeric;
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'AUTH: Hanya Super Admin yang dapat mengelola langganan.' USING ERRCODE = '42501';
  END IF;
  IF p_tenant IS NULL THEN
    RAISE EXCEPTION 'Tenant wajib diisi.' USING ERRCODE = '22023';
  END IF;
  IF p_overrides IS NULL OR jsonb_typeof(p_overrides) <> 'object' THEN
    RAISE EXCEPTION 'Override harus berupa objek JSON.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_tenant FROM public.tenants WHERE id = p_tenant FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tenant tidak ditemukan.' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO s FROM public.tenant_subscriptions WHERE tenant_id = p_tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tenant belum punya langganan. Setel paket terlebih dahulu.' USING ERRCODE = '55000';
  END IF;
  IF s.plan_code <> 'CUSTOM' THEN
    RAISE EXCEPTION 'Override batas hanya untuk paket CUSTOM (paket tenant: %).', s.plan_code USING ERRCODE = '22023';
  END IF;

  FOR v_key, v_val IN SELECT key, value FROM jsonb_each(p_overrides) LOOP
    IF v_key IN ('max_branches', 'max_active_users', 'max_recipes', 'max_materials', 'max_pos_orders_per_day') THEN
      IF jsonb_typeof(v_val) = 'null' THEN
        v_clean := v_clean || jsonb_build_object(v_key, NULL);
      ELSE
        IF jsonb_typeof(v_val) <> 'number' THEN
          RAISE EXCEPTION 'Nilai % harus bilangan bulat atau null.', v_key USING ERRCODE = '22023';
        END IF;
        v_num := (v_val #>> '{}')::numeric;
        IF v_num <> trunc(v_num) OR v_num < 0 OR v_num > 1000000 THEN
          RAISE EXCEPTION 'Nilai % harus bilangan bulat 0 sampai 1000000.', v_key USING ERRCODE = '22023';
        END IF;
        v_clean := v_clean || jsonb_build_object(v_key, v_num::bigint);
      END IF;
    ELSIF v_key = 'pos_soft_buffer_pct' THEN
      IF jsonb_typeof(v_val) <> 'number' THEN
        RAISE EXCEPTION 'Nilai pos_soft_buffer_pct harus bilangan bulat 0 sampai 100.' USING ERRCODE = '22023';
      END IF;
      v_num := (v_val #>> '{}')::numeric;
      IF v_num <> trunc(v_num) OR v_num < 0 OR v_num > 100 THEN
        RAISE EXCEPTION 'Nilai pos_soft_buffer_pct harus bilangan bulat 0 sampai 100.' USING ERRCODE = '22023';
      END IF;
      v_clean := v_clean || jsonb_build_object(v_key, v_num::integer);
    ELSIF v_key = 'features' THEN
      IF jsonb_typeof(v_val) <> 'object'
         OR (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(v_val) AS k) IS DISTINCT FROM ARRAY['central_ibt', 'po_flow']
         OR jsonb_typeof(v_val -> 'central_ibt') <> 'boolean' OR jsonb_typeof(v_val -> 'po_flow') <> 'boolean' THEN
        RAISE EXCEPTION 'features harus memuat tepat central_ibt dan po_flow bernilai boolean.' USING ERRCODE = '22023';
      END IF;
      v_clean := v_clean || jsonb_build_object('features', v_val);
    ELSE
      RAISE EXCEPTION 'Kunci override tidak dikenal: %', v_key USING ERRCODE = '22023';
    END IF;
  END LOOP;

  UPDATE public.tenant_subscriptions SET limit_overrides = v_clean, updated_by = auth.uid(), updated_at = now() WHERE tenant_id = p_tenant;

  PERFORM public.bv2_plan_write_audit(
    p_tenant, 'SET_LIMIT_OVERRIDES',
    format('Override batas tenant %s (@%s) diubah oleh Superadmin.', v_tenant.company_name, v_tenant.name),
    'tenant_subscriptions', p_tenant::text,
    jsonb_build_object('before', s.limit_overrides, 'after', v_clean));

  RETURN jsonb_build_object('tenant_id', p_tenant, 'limit_overrides', v_clean, 'limits', public.bv2_tenant_limits(p_tenant));
END;
$function$;

-- 7. set_plan_setting_v1: saklar penegakan global (satu-satunya kunci yang dikenal: enforcement_enabled, nilai boolean). ------
-- Tanpa baris audit_logs (PL-12: audit_logs.tenant_id NOT NULL). Jejak: updated_by dan updated_at pada plan_settings, serta
-- nilai lama dan baru pada hasil.
CREATE OR REPLACE FUNCTION public.set_plan_setting_v1(p_key text, p_value jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_old jsonb;
BEGIN
  IF NOT public.is_super_admin() THEN
    RAISE EXCEPTION 'AUTH: Hanya Super Admin yang dapat mengelola langganan.' USING ERRCODE = '42501';
  END IF;
  IF p_key IS DISTINCT FROM 'enforcement_enabled' THEN
    RAISE EXCEPTION 'Pengaturan tidak dikenal: %', p_key USING ERRCODE = '22023';
  END IF;
  IF p_value IS NULL OR jsonb_typeof(p_value) <> 'boolean' THEN
    RAISE EXCEPTION 'Nilai enforcement_enabled harus boolean.' USING ERRCODE = '22023';
  END IF;

  SELECT value INTO v_old FROM public.plan_settings WHERE key = p_key FOR UPDATE;
  INSERT INTO public.plan_settings (key, value, updated_by, updated_at) VALUES (p_key, p_value, auth.uid(), now())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at;

  RETURN jsonb_build_object('key', p_key, 'old_value', v_old, 'new_value', p_value);
END;
$function$;

-- 8. Hak akses. Default ACL Supabase memberi EXECUTE ke anon dan authenticated pada fungsi baru, jadi dicabut eksplisit. ---------
REVOKE ALL ON FUNCTION
  public.bv2_plan_write_audit(uuid, text, text, text, text, jsonb),
  public.set_tenant_plan_v1(uuid, text, text, timestamptz, date, text),
  public.record_subscription_payment_v1(uuid, integer, date, integer, text, text),
  public.void_subscription_payment_v1(uuid, text),
  public.set_limit_overrides_v1(uuid, jsonb),
  public.set_plan_setting_v1(text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.set_tenant_plan_v1(uuid, text, text, timestamptz, date, text),
  public.record_subscription_payment_v1(uuid, integer, date, integer, text, text),
  public.void_subscription_payment_v1(uuid, text),
  public.set_limit_overrides_v1(uuid, jsonb),
  public.set_plan_setting_v1(text, jsonb)
  TO authenticated;
