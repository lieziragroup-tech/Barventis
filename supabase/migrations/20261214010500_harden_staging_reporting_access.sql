-- Separate go-live follow-up. Requires 20261214010400; verify on an isolated database first.
BEGIN;

DO $reporting_views$
DECLARE
  v_view text;
BEGIN
  FOREACH v_view IN ARRAY ARRAY['daily_inventory', 'v_inventory_variance', 'v_item_usage', 'v_menu_engineering'] LOOP
    IF EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = v_view AND c.relkind = 'v'
    ) THEN
      EXECUTE format('ALTER VIEW public.%I SET (security_invoker = true)', v_view);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon', v_view);
    END IF;
  END LOOP;
END;
$reporting_views$;

-- Same input, output, and metric contract as the existing v13 dashboard summary.
CREATE OR REPLACE FUNCTION public.get_owner_multi_branch_summary(
  p_tenant_id UUID,
  p_month INT,
  p_year INT
)
RETURNS TABLE (
  branch_id UUID,
  branch_code VARCHAR,
  branch_name VARCHAR,
  is_central BOOLEAN,
  is_active BOOLEAN,
  staff_count BIGINT,
  material_count BIGINT,
  low_stock_count BIGINT,
  stock_valuation NUMERIC,
  pos_sales NUMERIC,
  actual_cogs NUMERIC,
  food_cost_pct NUMERIC
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_tenant UUID := public.managed_staff_owner_tenant_v19();
  v_start DATE;
  v_end DATE;
BEGIN
  IF p_tenant_id IS DISTINCT FROM v_tenant THEN
    RAISE EXCEPTION 'Ringkasan cabang hanya tersedia untuk tenant Owner aktif.' USING ERRCODE = '42501';
  END IF;

  v_start := make_date(p_year, p_month, 1);
  v_end := (v_start + INTERVAL '1 month - 1 day')::DATE;

  RETURN QUERY
  SELECT
    b.id AS branch_id,
    b.code AS branch_code,
    b.name AS branch_name,
    b.is_central,
    b.is_active,
    (SELECT count(*) FROM public.users u WHERE u.tenant_id = v_tenant AND u.branch_id = b.id) AS staff_count,
    (SELECT count(*) FROM public.materials m WHERE m.tenant_id = v_tenant AND m.branch_id = b.id) AS material_count,
    (SELECT count(*) FROM public.materials m WHERE m.tenant_id = v_tenant AND m.branch_id = b.id
      AND (COALESCE(m.qty_resto, 0) + COALESCE(m.qty_central, 0)) < COALESCE(NULLIF(m.min_stock, 0), 15)) AS low_stock_count,
    COALESCE((SELECT sum((COALESCE(m.qty_resto, 0) + COALESCE(m.qty_central, 0)) * COALESCE(NULLIF(m.new_price, 0), m.price, 0))
      FROM public.materials m WHERE m.tenant_id = v_tenant AND m.branch_id = b.id), 0)::NUMERIC AS stock_valuation,
    COALESCE((SELECT sum(abs(tx.amount)) FROM public.transactions tx
      WHERE tx.tenant_id = v_tenant AND tx.branch_id = b.id AND tx.type = 'POS_SALE'
        AND tx.date >= v_start AND tx.date <= v_end), 0)::NUMERIC AS pos_sales,
    COALESCE((SELECT sum(abs(tx.amount)) FROM public.transactions tx
      WHERE tx.tenant_id = v_tenant AND tx.branch_id = b.id AND tx.type = 'POS_DEDUCTION'
        AND tx.date >= v_start AND tx.date <= v_end), 0)::NUMERIC AS actual_cogs,
    CASE
      WHEN COALESCE((SELECT sum(abs(tx.amount)) FROM public.transactions tx
        WHERE tx.tenant_id = v_tenant AND tx.branch_id = b.id AND tx.type = 'POS_SALE'
          AND tx.date >= v_start AND tx.date <= v_end), 0) > 0
      THEN ROUND(
        COALESCE((SELECT sum(abs(tx.amount)) FROM public.transactions tx
          WHERE tx.tenant_id = v_tenant AND tx.branch_id = b.id AND tx.type = 'POS_DEDUCTION'
            AND tx.date >= v_start AND tx.date <= v_end), 0)
        / NULLIF(COALESCE((SELECT sum(abs(tx.amount)) FROM public.transactions tx
          WHERE tx.tenant_id = v_tenant AND tx.branch_id = b.id AND tx.type = 'POS_SALE'
            AND tx.date >= v_start AND tx.date <= v_end), 0), 0) * 100, 1)
      ELSE 0
    END AS food_cost_pct
  FROM public.branches b
  WHERE b.tenant_id = v_tenant
  ORDER BY b.is_central DESC, b.created_at ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_owner_multi_branch_summary(uuid, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_owner_multi_branch_summary(uuid, integer, integer) TO authenticated;

-- ACL containment only. The signed-in destructive flows require their separately reviewed guarded bodies.
REVOKE ALL ON FUNCTION public.delete_branch_cascade_v16(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_tenant_reset(uuid, boolean, text) FROM PUBLIC, anon;

NOTIFY pgrst, 'reload schema';
COMMIT;
