BEGIN;

CREATE FUNCTION public.get_owner_dashboard_finance_v19(p_start_date date, p_end_date date)
RETURNS TABLE(revenue numeric, actual_expense numeric, waste_loss numeric, theoretical_cogs numeric)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_tenant uuid := public.managed_staff_owner_tenant_v19();
BEGIN
  IF p_start_date IS NULL OR p_end_date IS NULL OR p_end_date < p_start_date THEN
    RAISE EXCEPTION 'Periode laporan Owner tidak valid.' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  WITH period_transactions AS MATERIALIZED (
    SELECT t.branch_id, t.date, t.type, abs(coalesce(t.amount, 0)) AS amount, t.source_record_id
    FROM public.transactions t
    JOIN public.branches b ON b.id = t.branch_id AND b.tenant_id = v_tenant
    WHERE t.tenant_id = v_tenant AND t.date BETWEEN p_start_date AND p_end_date
      AND t.is_reversed IS NOT TRUE
      AND t.type IN ('POS_SALE', 'OUT', 'PURCHASE_IN', 'WASTE', 'BREAKAGE', 'EXPIRED')
  ),
  branch_totals AS (
    SELECT coalesce(sum(t.amount) FILTER (WHERE t.type = 'POS_SALE'), 0) AS sales,
           coalesce(sum(t.amount) FILTER (WHERE t.type = 'OUT'), 0) AS stock_out,
           coalesce(sum(t.amount) FILTER (WHERE t.type = 'PURCHASE_IN'), 0) AS purchases,
           coalesce(sum(t.amount) FILTER (WHERE t.type IN ('WASTE', 'BREAKAGE', 'EXPIRED')), 0) AS waste
    FROM period_transactions t
    GROUP BY t.branch_id
  ),
  financial_totals AS (
    -- Apply the single-branch OUT-or-purchase rule before aggregating branches.
    SELECT coalesce(sum(b.sales), 0) AS sales,
           coalesce(sum(CASE WHEN b.stock_out > 0 THEN b.stock_out ELSE b.purchases END), 0) AS actual,
           coalesce(sum(b.waste), 0) AS waste
    FROM branch_totals b
  ),
  theory_totals AS (
    SELECT sum(e.expected_cost_value) AS cost,
           bool_and(e.coverage IN ('exact', 'legacy_period') AND e.expected_cost_value >= 0
             AND e.expected_cost_value IS NOT NULL AND m.id IS NOT NULL
             AND (e.stock_unit IS NULL OR public.material_unit_key_v18(e.stock_unit) =
               public.material_unit_key_v18(m.unit))) AS valid
    FROM public.get_expected_usage_for_range_v18(v_tenant, NULL, p_start_date, p_end_date) e
    JOIN public.branches b ON b.id = e.branch_id AND b.tenant_id = v_tenant
    LEFT JOIN public.materials m ON m.id = e.material_id AND m.tenant_id = v_tenant AND m.branch_id = e.branch_id
  )
  SELECT f.sales, f.actual, f.waste,
    CASE WHEN c.valid AND NOT EXISTS (
      SELECT 1 FROM period_transactions t
      WHERE t.type = 'POS_SALE' AND t.amount > 0
        AND NOT EXISTS (
          SELECT 1 FROM public.expected_usage_daily d
          WHERE d.tenant_id = v_tenant AND d.branch_id = t.branch_id AND d.sales_date = t.date
            AND d.source_file_hash = t.source_record_id
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.expected_usage l
          WHERE l.tenant_id = v_tenant AND l.branch_id = t.branch_id
            AND l.source_file_hash = t.source_record_id AND l.material_id IS NOT NULL
            AND l.week_start >= p_start_date AND l.week_end <= p_end_date
            AND t.date BETWEEN l.week_start AND l.week_end
            AND NOT EXISTS (
              SELECT 1 FROM public.expected_usage_daily d
              WHERE d.tenant_id = v_tenant AND d.branch_id = l.branch_id
                AND d.source_file_hash = l.source_file_hash
            )
        )
    ) THEN c.cost END
  FROM financial_totals f CROSS JOIN theory_totals c;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_owner_dashboard_finance_v19(date,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_owner_dashboard_finance_v19(date,date) TO authenticated;
NOTIFY pgrst, 'reload schema';

COMMIT;
