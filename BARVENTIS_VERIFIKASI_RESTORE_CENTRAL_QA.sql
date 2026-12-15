-- TC-BACKUP-081. Pemeriksaan pembanding Central QA untuk snapshot yang memuat arsip Owner 14 Des 2026 14.54 WIB.
-- Jalankan query yang sama pada sumber sekitar waktu snapshot dan pada target restore terpisah.
-- Satu SELECT read-only. Hasil menunjukkan status dan ID, serta tidak menampilkan nilai komersial.
WITH scope AS (
  SELECT '22867900-2519-429f-9567-3ea05877f916'::uuid AS tenant_id,
         '98b3bab1-6049-449e-bd78-6e6bda5bece7'::uuid AS branch_id
),
expected(relation_name,id,fingerprint) AS (
  VALUES
    ('material_location_costs', 4926, '7fe0f57c39a5685051f4409ff01ad70c46d9f8cd2a342af684e0d9403ffe88c0'),
    ('material_location_costs', 4927, '0c420334253d9c33a9559d18021e0f23175436b5fbd5ec7652a6765747fb2940'),
    ('material_location_costs', 4928, 'd3acc40e41d367035cce7b79c98b4d1481a2fa8d6ad3968adfbe6ff2cfa99d25'),
    ('material_location_costs', 4929, '21f85876d56edbd8cc1e6c2b8c17e7d26a40eca85a296cd8955dcef561962dad'),
    ('material_location_costs', 4932, '5ba4b74b8b328a1bbe1874d9382af1a419acb7c91672e575c18f2432006e09b6'),
    ('material_location_costs', 4933, '570954c2154840cc92aaad2a8e1f56d9e5997a9bfe878cbf7b567af580f5f044'),
    ('materials', 5787, '14ff6ce96fd2b08433a27ce6d56b2226e7ed2890389c01725c30bbbe591f01d6'),
    ('materials', 5788, 'f7e4312201f897f34f738899ad8afb40bd31a2a60ec8bff433b46a27ad4a7aa6'),
    ('materials', 5790, 'e832884a87fe9cede8b4b58c9d2b7a9a0608805482296adbe8daa9948fb73675')
),
in_scope AS (
  SELECT 'materials'::text AS relation_name, m.id, to_jsonb(m) AS record
  FROM public.materials m, scope s WHERE m.tenant_id=s.tenant_id AND m.branch_id=s.branch_id
  UNION ALL
  SELECT 'material_location_costs', c.id, to_jsonb(c)
  FROM public.material_location_costs c, scope s WHERE c.tenant_id=s.tenant_id AND c.branch_id=s.branch_id
),
actual AS (
  SELECT a.relation_name, a.id,
         encode(sha256(convert_to(n.record::text,'UTF8')),'hex') AS fingerprint
  FROM in_scope a
  CROSS JOIN LATERAL (
    SELECT jsonb_object_agg(kv.key, CASE
      WHEN jsonb_typeof(kv.value)='number' THEN to_jsonb(trim_scale((kv.value #>> '{}')::numeric))
      WHEN kv.key IN ('created_at','updated_at') AND jsonb_typeof(kv.value)='string'
        THEN to_jsonb(to_char((kv.value #>> '{}')::timestamptz AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))
      ELSE kv.value END) AS record
    FROM jsonb_each(a.record) kv
  ) n
),
comparison AS (
  SELECT coalesce(e.relation_name,a.relation_name) AS relation_name,
         coalesce(e.id,a.id) AS id,
         CASE WHEN a.id IS NULL THEN 'missing'
              WHEN e.id IS NULL THEN 'unexpected'
              WHEN e.fingerprint IS DISTINCT FROM a.fingerprint THEN 'mismatched'
              ELSE 'matched' END AS result
  FROM expected e FULL OUTER JOIN actual a USING (relation_name,id)
)
-- BEGIN RESULT
SELECT
  CASE WHEN count(*) FILTER (WHERE result='matched')=9
            AND count(*) FILTER (WHERE result<>'matched')=0 THEN 'PASS' ELSE 'FAIL' END AS status,
  (count(*) FILTER (WHERE relation_name='materials' AND result='matched'))::int AS matched_materials,
  (count(*) FILTER (WHERE relation_name='material_location_costs' AND result='matched'))::int AS matched_location_costs,
  coalesce(jsonb_agg(jsonb_build_object('table',relation_name,'id',id) ORDER BY relation_name,id)
    FILTER (WHERE result='missing'),'[]'::jsonb) AS missing_ids,
  coalesce(jsonb_agg(jsonb_build_object('table',relation_name,'id',id) ORDER BY relation_name,id)
    FILTER (WHERE result='unexpected'),'[]'::jsonb) AS unexpected_ids,
  coalesce(jsonb_agg(jsonb_build_object('table',relation_name,'id',id) ORDER BY relation_name,id)
    FILTER (WHERE result='mismatched'),'[]'::jsonb) AS mismatched_ids
FROM comparison;
