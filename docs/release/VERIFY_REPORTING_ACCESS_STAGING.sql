-- Read-only. Verify catalog permissions after the separately approved reporting migration.
WITH view_targets(name) AS (
  VALUES ('daily_inventory'), ('v_inventory_variance'), ('v_item_usage'), ('v_menu_engineering')
), views AS (
  SELECT t.name, c.oid, c.reloptions
  FROM view_targets t
  LEFT JOIN pg_namespace n ON n.nspname = 'public'
  LEFT JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = t.name AND c.relkind = 'v'
), fn_targets(name, signature) AS (
  VALUES ('Ringkasan Owner', 'public.get_owner_multi_branch_summary(uuid,integer,integer)'),
         ('Hapus cabang', 'public.delete_branch_cascade_v16(uuid,uuid)'),
         ('Persetujuan reset', 'public.approve_tenant_reset(uuid,boolean,text)')
), functions AS (
  SELECT t.name, p.oid, p.prosrc FROM fn_targets t LEFT JOIN pg_proc p ON p.oid = to_regprocedure(t.signature)
)
SELECT 'View ' || name AS pemeriksaan,
       coalesce('security_invoker=true' = ANY(reloptions), false)
         AND coalesce(has_table_privilege('authenticated', oid, 'SELECT'), false)
         AND NOT coalesce(has_table_privilege('anon', oid, 'SELECT'), false) AS lulus
FROM views
UNION ALL
SELECT name || ' · izin anonim', oid IS NOT NULL AND NOT coalesce(has_function_privilege('anon', oid, 'EXECUTE'), false)
FROM functions
UNION ALL
SELECT 'Ringkasan Owner · scope tenant', coalesce(
  position('managed_staff_owner_tenant_v19' IN prosrc) > 0
  AND position('p_tenant_id IS DISTINCT FROM v_tenant' IN prosrc) > 0, false)
FROM functions WHERE name = 'Ringkasan Owner'
UNION ALL
SELECT name || ' · cakupan perubahan Oktober', coalesce(
  position('internal_actor_role()' IN prosrc) > 0 AND position('42501' IN prosrc) > 0
  AND position('expected_usage_daily' IN prosrc) > 0, false)
FROM functions WHERE name IN ('Hapus cabang', 'Persetujuan reset')
ORDER BY 1;
