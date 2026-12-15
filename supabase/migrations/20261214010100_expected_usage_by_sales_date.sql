BEGIN;

CREATE TABLE public.expected_usage_daily (
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  sales_date date NOT NULL,
  material_id bigint NOT NULL REFERENCES public.materials(id) ON DELETE CASCADE,
  stock_unit text NOT NULL CHECK (btrim(stock_unit) <> ''),
  expected_qty numeric NOT NULL CHECK (expected_qty > 0),
  expected_cost_value numeric NOT NULL CHECK (expected_cost_value >= 0),
  total_sold numeric NOT NULL CHECK (total_sold > 0),
  source_file_hash text NOT NULL CHECK (btrim(source_file_hash) <> ''),
  PRIMARY KEY (tenant_id, branch_id, sales_date, material_id, source_file_hash)
);

CREATE INDEX expected_usage_daily_import_lookup
  ON public.expected_usage_daily (tenant_id, branch_id, source_file_hash, material_id);

ALTER TABLE public.expected_usage_daily ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.expected_usage_daily FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.expected_usage_daily TO authenticated;

CREATE POLICY expected_usage_daily_read_branch
  ON public.expected_usage_daily FOR SELECT TO authenticated
  USING (
    public.bv2_is_superadmin()
    OR (
      tenant_id = public.bv2_auth_tenant_id()
      AND (public.bv2_is_admin() OR branch_id = public.bv2_auth_branch_id())
    )
  );

-- Prefer dated facts. Keep period-only imports usable on a fully covered range without
-- inventing a daily allocation. The import lookup includes dates outside the requested
-- range so the same import cannot reappear as legacy theory on a day with no sales.
CREATE FUNCTION public.get_expected_usage_for_range_v18(
  p_tenant_id uuid,
  p_branch_id uuid,
  p_start_date date,
  p_end_date date
)
RETURNS TABLE (
  branch_id uuid,
  material_id bigint,
  stock_unit text,
  expected_qty numeric,
  expected_cost_value numeric,
  unit_cost_snapshot numeric,
  total_sold numeric,
  coverage text
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $function$
  WITH common_rows AS (
    SELECT d.branch_id, d.material_id, d.stock_unit,
      d.expected_qty, d.expected_cost_value, d.total_sold, 'exact'::text AS coverage
    FROM public.expected_usage_daily d
    WHERE d.tenant_id = p_tenant_id
      AND (p_branch_id IS NULL OR d.branch_id = p_branch_id)
      AND d.sales_date BETWEEN p_start_date AND p_end_date

    UNION ALL

    SELECT l.branch_id, l.material_id, NULL::text AS stock_unit,
      CASE WHEN l.week_start >= p_start_date AND l.week_end <= p_end_date THEN l.expected_qty END,
      CASE WHEN l.week_start >= p_start_date AND l.week_end <= p_end_date THEN
        coalesce(l.expected_cost_value, l.expected_qty * l.unit_cost_snapshot) END,
      CASE WHEN l.week_start >= p_start_date AND l.week_end <= p_end_date THEN l.total_sold END,
      CASE WHEN l.week_start = l.week_end THEN 'exact'
        WHEN l.week_start >= p_start_date AND l.week_end <= p_end_date THEN 'legacy_period'
        ELSE 'legacy_unallocated' END
    FROM public.expected_usage l
    WHERE l.tenant_id = p_tenant_id AND l.material_id IS NOT NULL
      AND (p_branch_id IS NULL OR l.branch_id = p_branch_id)
      AND l.week_start <= p_end_date AND l.week_end >= p_start_date
      AND NOT EXISTS (
        SELECT 1
        FROM public.expected_usage_daily d
        WHERE d.tenant_id = l.tenant_id AND d.branch_id = l.branch_id
          AND d.material_id = l.material_id AND d.source_file_hash = l.source_file_hash
      )
  )
  SELECT c.branch_id, c.material_id, c.stock_unit,
    SUM(c.expected_qty),
    CASE WHEN count(*) = count(c.expected_cost_value) THEN SUM(c.expected_cost_value) END,
    CASE WHEN count(*) = count(c.expected_cost_value)
      THEN SUM(c.expected_cost_value) / nullif(SUM(c.expected_qty), 0) END,
    SUM(c.total_sold), c.coverage
  FROM common_rows c
  WHERE p_start_date <= p_end_date
    AND (p_tenant_id = public.bv2_auth_tenant_id() OR public.bv2_is_superadmin())
    AND (public.bv2_is_admin() OR public.bv2_is_superadmin() OR c.branch_id = public.bv2_auth_branch_id())
  GROUP BY c.branch_id, c.material_id, c.stock_unit, c.coverage;
$function$;

REVOKE ALL ON FUNCTION public.get_expected_usage_for_range_v18(uuid,uuid,date,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_expected_usage_for_range_v18(uuid,uuid,date,date) TO authenticated;

-- Old clients can use their branch-filtered fallback while rolling over to the dated
-- endpoint. This legacy RPC itself lacks a branch parameter and bypasses table RLS.
DO $revoke_legacy$
BEGIN
  IF to_regprocedure('public.get_daily_pos_theoretical_usage_v9(uuid,date)') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.get_daily_pos_theoretical_usage_v9(uuid,date) FROM PUBLIC, anon, authenticated;
  END IF;
END;
$revoke_legacy$;

COMMIT;
