-- Preserve 0.001 pack for one gram out of a 1,000 gram pack.
-- This migration widens existing decimal columns. It does not reinterpret stock units or rewrite balances.
DO $migration$
DECLARE
  saved_views jsonb;
  view_info jsonb;
  stock_column record;
  acl_entry record;
  grantee_sql text;
BEGIN
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'name', c.relname,
    'definition', pg_get_viewdef(c.oid, false),
    'owner', pg_get_userbyid(c.relowner),
    'options', array_to_string(c.reloptions, ', '),
    'comment', obj_description(c.oid, 'pg_class'),
    'acl', coalesce(c.relacl, acldefault('r', c.relowner))::text
  )), '[]'::jsonb) INTO saved_views
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'v'
    AND c.relname IN ('v_inventory_variance', 'v_item_usage');

  FOR view_info IN SELECT value FROM jsonb_array_elements(saved_views)
  LOOP
    -- A different dependency graph stops the transaction instead of dropping dependent objects.
    EXECUTE format('DROP VIEW public.%I', view_info->>'name');
  END LOOP;

  FOR stock_column IN
    SELECT table_name, column_name, numeric_precision, numeric_scale
    FROM information_schema.columns
    WHERE table_schema = 'public' AND data_type = 'numeric'
      AND numeric_scale BETWEEN 0 AND 3
      AND (
        (table_name = 'materials' AND column_name IN ('qty_resto', 'qty_central'))
        OR (table_name = 'transactions' AND column_name = 'qty')
        OR (table_name = 'material_batches' AND column_name IN ('quantity', 'qty_resto', 'qty_central'))
        OR (table_name = 'expected_usage' AND column_name = 'expected_qty')
        OR (table_name = 'daily_inventory_items' AND column_name IN (
          'in_qty', 'out_qty', 'closing_qty', 'system_qty', 'variance', 'prev_full_qty', 'full_qty', 'broken_qty', 'waste_qty'
        ))
      )
  LOOP
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN %I TYPE numeric(%s,4)',
      stock_column.table_name, stock_column.column_name,
      greatest(16, stock_column.numeric_precision - stock_column.numeric_scale + 4));
  END LOOP;

  FOR view_info IN SELECT value FROM jsonb_array_elements(saved_views)
  LOOP
    EXECUTE format('CREATE VIEW public.%I%s AS %s',
      view_info->>'name',
      CASE WHEN view_info->>'options' IS NOT NULL THEN format(' WITH (%s)', view_info->>'options') ELSE '' END,
      view_info->>'definition');
    IF view_info->>'comment' IS NOT NULL THEN
      EXECUTE format('COMMENT ON VIEW public.%I IS %L', view_info->>'name', view_info->>'comment');
    END IF;

    FOR acl_entry IN
      SELECT DISTINCT p.grantee FROM pg_class c
      CROSS JOIN LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) p
      WHERE c.oid = format('public.%I', view_info->>'name')::regclass AND p.grantee <> c.relowner
    LOOP
      grantee_sql := CASE WHEN acl_entry.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(acl_entry.grantee)) END;
      EXECUTE format('REVOKE ALL ON public.%I FROM %s', view_info->>'name', grantee_sql);
    END LOOP;

    FOR acl_entry IN SELECT * FROM aclexplode((view_info->>'acl')::aclitem[])
    LOOP
      grantee_sql := CASE WHEN acl_entry.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(acl_entry.grantee)) END;
      EXECUTE format('GRANT %s ON public.%I TO %s%s', acl_entry.privilege_type, view_info->>'name',
        grantee_sql, CASE WHEN acl_entry.is_grantable THEN ' WITH GRANT OPTION' ELSE '' END);
    END LOOP;
    EXECUTE format('ALTER VIEW public.%I OWNER TO %I', view_info->>'name', view_info->>'owner');
  END LOOP;
END
$migration$;
