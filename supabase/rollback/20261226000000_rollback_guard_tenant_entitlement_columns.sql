-- Rollback untuk 20261226000000_guard_tenant_entitlement_columns.sql.
-- Peringatan: setelah rollback, role tenant dengan hak UPDATE pada baris tenants miliknya (owner, admin,
-- head bar, supervisor) kembali dapat mengubah plan_type, pos_daily_limit, recipe_limit, dan status lewat REST.
DROP TRIGGER IF EXISTS bv2_guard_tenant_entitlement_trg ON public.tenants;
DROP FUNCTION IF EXISTS public.bv2_guard_tenant_entitlement();
