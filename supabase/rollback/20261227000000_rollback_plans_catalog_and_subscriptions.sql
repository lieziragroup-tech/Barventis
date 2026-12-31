-- Rollback TP-1 (20261227000000_plans_catalog_and_subscriptions.sql).
-- Aman dijalankan hanya selagi data langganan masih sama dengan hasil backfill dan buku pembayaran kosong
-- (yaitu sebelum TP-2 dipakai). Bila tidak, rollback berhenti agar data pembayaran dan paket tidak hilang diam-diam.
-- tenants.plan_type tidak diubah oleh TP-1, jadi tidak ada yang perlu dipulihkan di tabel tenants.
DO $$
BEGIN
  IF to_regclass('public.subscription_payments') IS NOT NULL AND EXISTS (SELECT 1 FROM public.subscription_payments) THEN
    RAISE EXCEPTION 'Rollback dihentikan: subscription_payments berisi data pembayaran. Ekspor datanya, lalu kosongkan secara sadar.';
  END IF;
  IF to_regclass('public.tenant_subscriptions') IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.tenant_subscriptions
    WHERE plan_code <> 'CUSTOM' OR state <> 'ACTIVE' OR period_end IS NOT NULL OR period_start IS NOT NULL
       OR trial_ends_at IS NOT NULL OR limit_overrides <> '{}'::jsonb OR grace_days <> 7
       OR note IS DISTINCT FROM 'grandfathered TP-1: tanpa batas, tanpa akhir periode'
  ) THEN
    RAISE EXCEPTION 'Rollback dihentikan: tenant_subscriptions sudah berbeda dari hasil backfill. Kembalikan paket tenant ke CUSTOM bawaan atau ekspor datanya dulu.';
  END IF;
END $$;

DROP FUNCTION IF EXISTS public.get_my_entitlements_v1();
DROP FUNCTION IF EXISTS public.bv2_tenant_limits(uuid);
DROP FUNCTION IF EXISTS public.bv2_tenant_effective_state(uuid);
DROP FUNCTION IF EXISTS public.bv2_plan_usage(uuid, text);
DROP FUNCTION IF EXISTS public.bv2_plan_enforcement_enabled();
DROP TABLE IF EXISTS public.subscription_payments;
DROP FUNCTION IF EXISTS public.bv2_subscription_payments_guard();
DROP TABLE IF EXISTS public.tenant_subscriptions;
DROP TABLE IF EXISTS public.plan_settings;
DROP TABLE IF EXISTS public.subscription_plans;
