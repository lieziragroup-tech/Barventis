-- Rollback TP-2 (20261227000100_plans_superadmin_rpcs.sql).
-- Menghapus kelima RPC Superadmin, pembantu audit, dan CHECK override-hanya-CUSTOM.
-- Tidak menyentuh data: langganan, pembayaran, dan pengaturan tetap seperti terakhir ditulis. Baris audit_logs yang sudah
-- ditulis RPC bersifat immutable dan tetap ada. Tenants.plan_type yang sudah disinkronkan RPC (UMKM, RESTO, CUSTOM) tidak
-- dikembalikan; nilai lama tiap tenant tersimpan di tenant_subscriptions.legacy_plan_type (diisi TP-1).
-- Setelah rollback, panel Superadmin versi TP-2 tidak berfungsi; kembalikan juga rilis aplikasinya.
DROP FUNCTION IF EXISTS public.set_plan_setting_v1(text, jsonb);
DROP FUNCTION IF EXISTS public.set_limit_overrides_v1(uuid, jsonb);
DROP FUNCTION IF EXISTS public.void_subscription_payment_v1(uuid, text);
DROP FUNCTION IF EXISTS public.record_subscription_payment_v1(uuid, integer, date, integer, text, text);
DROP FUNCTION IF EXISTS public.set_tenant_plan_v1(uuid, text, text, timestamptz, date, text);
DROP FUNCTION IF EXISTS public.bv2_plan_write_audit(uuid, text, text, text, text, jsonb);
ALTER TABLE public.tenant_subscriptions DROP CONSTRAINT IF EXISTS tenant_subscriptions_overrides_plan_chk;
