-- Read-only. Run this in Barventis staging after the five P0 migrations.
WITH rpc_targets(label, signature) AS (
  VALUES
    ('02 Konversi satuan', 'public.convert_material_qty_to_stock_unit_v3(uuid,bigint,numeric,text)'),
    ('03 Teori harian', 'public.get_expected_usage_for_range_v18(uuid,uuid,date,date)'),
    ('04 Simpan ESB', 'public.commit_esb_sales_import_v1(uuid,date,date,text,text,text,text,text,jsonb,jsonb,jsonb)'),
    ('05 Wrapper closing v14', 'public.save_daily_inventory_atomic_v14(uuid,uuid,date,text,jsonb,boolean)')
),
rpc_status AS (
  SELECT t.label, t.signature, p.oid,
    coalesce(has_function_privilege('authenticated', p.oid, 'EXECUTE'), false) AS authenticated_exec,
    coalesce(has_function_privilege('anon', p.oid, 'EXECUTE'), false) AS anon_exec
  FROM rpc_targets t
  CROSS JOIN LATERAL (SELECT to_regprocedure(t.signature) AS oid) p
),
qty_targets(table_name, column_name) AS (
  VALUES ('materials','qty_resto'), ('materials','qty_central'),
    ('transactions','qty'), ('material_batches','qty_resto'), ('material_batches','qty_central'),
    ('expected_usage','expected_qty'), ('daily_inventory_items','in_qty'),
    ('daily_inventory_items','out_qty'), ('daily_inventory_items','closing_qty')
),
qty_status AS (
  SELECT t.table_name, t.column_name, c.data_type, c.numeric_scale,
    coalesce(c.data_type = 'numeric' AND (c.numeric_scale IS NULL OR c.numeric_scale >= 4), false) AS ok
  FROM qty_targets t
  LEFT JOIN information_schema.columns c
    ON c.table_schema = 'public' AND c.table_name = t.table_name AND c.column_name = t.column_name
),
feature_checks(label, passed, detail) AS (
  SELECT '01 Presisi stok', bool_and(ok),
    jsonb_object_agg(table_name || '.' || column_name,
      CASE WHEN data_type = 'numeric' THEN coalesce(numeric_scale::text, 'numeric tanpa skala tetap')
           ELSE coalesce(data_type, 'kolom tidak ada') END)
  FROM qty_status
  UNION ALL
  SELECT '02 Helper satuan kandidat',
    to_regprocedure('public.material_unit_key_v18(text)') IS NOT NULL
      AND to_regprocedure('public.material_pack_definition_v18(text,text)') IS NOT NULL,
    jsonb_build_object('helper', 'material_unit_key_v18 / material_pack_definition_v18')
  UNION ALL
  SELECT '03 Tabel teori harian dan RLS',
    coalesce((SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = to_regclass('public.expected_usage_daily')), false),
    jsonb_build_object('table', 'public.expected_usage_daily')
  UNION ALL
  SELECT '04 Kolom jejak impor ESB', count(*) = 3,
    jsonb_build_object('kolom_ditemukan', count(*))
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'pos_upload_logs'
    AND column_name IN ('source_rows', 'mapping_decisions', 'superseded_at')
  UNION ALL
  SELECT '05 Guard FEFO dan mutasi lot closing',
    coalesce((SELECT position('Saldo lot dan master' IN p.prosrc) > 0
                     AND position('EOD_OUT' IN p.prosrc) > 0
             FROM pg_proc p
             WHERE p.oid = to_regprocedure('public.atomic_save_daily_inventory_v4(uuid,date,text,jsonb,boolean,uuid)')), false),
    jsonb_build_object('fungsi_internal', 'public.atomic_save_daily_inventory_v4')
)
SELECT label AS pemeriksaan, passed AS lulus, detail AS rincian FROM feature_checks
UNION ALL
SELECT label || ' · RPC', oid IS NOT NULL AND authenticated_exec AND NOT anon_exec,
  jsonb_build_object('signature', signature, 'installed', oid IS NOT NULL,
    'authenticated_can_execute', authenticated_exec, 'anon_can_execute', anon_exec)
FROM rpc_status
ORDER BY 1;
