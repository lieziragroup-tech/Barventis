-- Read-only. Check active materials with expiry tracking before a stock-writing release.
WITH tracked AS (
  SELECT id, tenant_id, branch_id, coalesce(qty_resto, 0) AS resto, coalesce(qty_central, 0) AS central
  FROM public.materials
  WHERE is_active IS TRUE AND expiry_tracking_enabled IS TRUE
), lots_by_material AS (
  SELECT b.material_id, b.tenant_id, b.branch_id,
         sum(coalesce(b.qty_resto, 0)) AS resto,
         sum(coalesce(b.qty_central, 0)) AS central,
         bool_or((coalesce(b.qty_resto, 0) > 0 OR coalesce(b.qty_central, 0) > 0)
           AND (b.lot_qty_verified IS NOT TRUE OR coalesce(b.expired_date, b.expiry_date) IS NULL)) AS invalid
  FROM public.material_batches b
  JOIN tracked m ON m.id = b.material_id AND m.tenant_id = b.tenant_id AND m.branch_id = b.branch_id
  WHERE lower(coalesce(b.status, 'active')) = 'active'
  GROUP BY b.material_id, b.tenant_id, b.branch_id
), reconciled AS (
  SELECT m.id, m.tenant_id, m.branch_id,
         m.resto IS DISTINCT FROM coalesce(l.resto, 0) AS resto_mismatch,
         m.central IS DISTINCT FROM coalesce(l.central, 0) AS central_mismatch,
         coalesce(l.invalid, false) AS invalid_positive_lot
  FROM tracked m
  LEFT JOIN lots_by_material l ON l.material_id = m.id AND l.tenant_id = m.tenant_id AND l.branch_id = m.branch_id
)
SELECT count(*) AS tracked_materials,
       count(*) FILTER (WHERE resto_mismatch) AS resto_mismatch,
       count(*) FILTER (WHERE central_mismatch) AS central_mismatch,
       count(*) FILTER (WHERE invalid_positive_lot) AS invalid_positive_lot,
       count(*) FILTER (WHERE resto_mismatch OR central_mismatch OR invalid_positive_lot) AS affected_materials
FROM reconciled;
