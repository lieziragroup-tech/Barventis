-- Barventis staging, fixture tenant BSD dan Kasuna yang sudah diverifikasi.
-- Ekspor berisi data asli. Simpan hasilnya secara privat dan jangan tempel isi arsip ke chat.
-- Satu SELECT, dengan snapshot konsisten pada level pernyataan PostgreSQL.
-- Ini merupakan cadangan data COGS dan material. Gunakan backup proyek Supabase
-- dan salinan Storage terpisah untuk latihan pemulihan sistem lengkap.
WITH scoped_tenant AS (
  SELECT id
  FROM public.tenants
  WHERE id = '22867900-2519-429f-9567-3ea05877f916'::uuid
), stock_materials AS (
  SELECT m.* FROM public.materials m JOIN scoped_tenant t ON t.id = m.tenant_id
), cogs_recipes AS (
  SELECT r.* FROM public.recipes r JOIN scoped_tenant t ON t.id = r.tenant_id
), cogs_ingredients AS (
  SELECT i.* FROM public.recipe_ingredients i JOIN cogs_recipes r ON r.id = i.recipe_id
  WHERE i.tenant_id IS NULL OR i.tenant_id = r.tenant_id
), cogs_history AS (
  SELECT v.* FROM public.recipe_versions v JOIN cogs_recipes r ON r.id = v.recipe_id
), conversions AS (
  SELECT c.* FROM public.unit_conversions c JOIN scoped_tenant t ON t.id = c.tenant_id
), location_costs AS (
  SELECT c.* FROM public.material_location_costs c JOIN scoped_tenant t ON t.id = c.tenant_id
)
SELECT jsonb_build_object(
  'tenant_id', t.id,
  'captured_at', statement_timestamp(),
  'counts', jsonb_build_object(
    'materials', (SELECT count(*) FROM stock_materials),
    'recipes', (SELECT count(*) FROM cogs_recipes),
    'recipe_ingredients', (SELECT count(*) FROM cogs_ingredients),
    'recipe_versions', (SELECT count(*) FROM cogs_history),
    'unit_conversions', (SELECT count(*) FROM conversions),
    'material_location_costs', (SELECT count(*) FROM location_costs)
  ),
  'payload', jsonb_build_object(
    'materials', (SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.id), '[]') FROM stock_materials m),
    'recipes', (SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id), '[]') FROM cogs_recipes r),
    'recipe_ingredients', (SELECT coalesce(jsonb_agg(to_jsonb(i) ORDER BY i.id), '[]') FROM cogs_ingredients i),
    'recipe_versions', (SELECT coalesce(jsonb_agg(to_jsonb(v) ORDER BY v.id), '[]') FROM cogs_history v),
    'unit_conversions', (SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.id), '[]') FROM conversions c),
    'material_location_costs', (SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.id), '[]') FROM location_costs c)
  )
) AS archive
FROM scoped_tenant t;
