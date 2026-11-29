-- Barventis v6.0 — Fase 1 Integrity Hardening (WBS 1.1 & WBS 1.4)
-- 1. Soft-delete support on recipes so historical pos_order_items / omzet are never destroyed
ALTER TABLE public.recipes
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz NULL;

CREATE INDEX IF NOT EXISTS idx_recipes_active_tenant_branch
  ON public.recipes (tenant_id, branch_id)
  WHERE deleted_at IS NULL;

-- 2. Persistent per-tenant overhead_pct (replacing hardcoded 0.05)
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS overhead_pct numeric(6,4) NOT NULL DEFAULT 0.05;
