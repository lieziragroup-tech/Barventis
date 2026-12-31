-- Rollback TP-3 (20261227000200): melepas seluruh penegakan batas dan fitur. Tidak menyentuh data apa pun.
-- Setelah ini semua penolakan PLAN_LIMIT, PLAN_FEATURE, dan PLAN_SUSPENDED hilang; saklar plan_settings dan tabel paket tidak berubah.
-- Aman dijalankan ulang. Untuk menghentikan penegakan SEKETIKA tanpa rollback, matikan saklar: set_plan_setting_v1('enforcement_enabled', false).
DROP TRIGGER IF EXISTS bv2_plan_limit_branches_trg ON public.branches;
DROP TRIGGER IF EXISTS bv2_plan_limit_users_trg ON public.users;
DROP TRIGGER IF EXISTS bv2_plan_limit_recipes_trg ON public.recipes;
DROP TRIGGER IF EXISTS bv2_plan_limit_materials_trg ON public.materials;
DROP TRIGGER IF EXISTS bv2_plan_limit_pos_orders_trg ON public.pos_orders;
DROP TRIGGER IF EXISTS bv2_plan_feature_central_ibt_trg ON public.inter_branch_transfers;
DROP TRIGGER IF EXISTS bv2_plan_feature_po_flow_trg ON public.invoices;
DROP FUNCTION IF EXISTS public.bv2_plan_limit_trg();
DROP FUNCTION IF EXISTS public.bv2_plan_feature_trg();
DROP FUNCTION IF EXISTS public.bv2_assert_plan_limit(uuid, text, text);
DROP FUNCTION IF EXISTS public.bv2_assert_plan_feature(uuid, text);
DROP INDEX IF EXISTS public.pos_orders_tenant_created_idx;
