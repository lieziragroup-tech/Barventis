-- Run after all five October P0 migrations, on staging.
WITH rpcs(label, oid) AS (
  VALUES
    ('atomic closing v14', to_regprocedure('public.save_daily_inventory_atomic_v14(uuid,uuid,date,text,jsonb,boolean)')),
    ('dated theory', to_regprocedure('public.get_expected_usage_for_range_v18(uuid,uuid,date,date)')),
    ('ESB atomic commit', to_regprocedure('public.commit_esb_sales_import_v1(uuid,date,date,text,text,text,text,text,jsonb,jsonb,jsonb)')),
    ('stock unit conversion', to_regprocedure('public.convert_material_qty_to_stock_unit_v3(uuid,bigint,numeric,text)'))
)
SELECT label, oid IS NOT NULL AS installed,
       coalesce(has_function_privilege('authenticated', oid, 'EXECUTE'), false) AS authenticated_can_execute,
       coalesce(has_function_privilege('anon', oid, 'EXECUTE'), false) AS anon_can_execute,
       to_regclass('public.expected_usage_daily') IS NOT NULL AS dated_theory_table_exists
FROM rpcs
ORDER BY label;
