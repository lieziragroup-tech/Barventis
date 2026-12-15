const normalizedLabel = (value) => String(value || '').trim().toLowerCase();

export function summarizeExpectedUsage(rows, materials) {
  const unitByMaterial = new Map(materials.map(material => [Number(material.id), material.unit]));
  const result = {};
  for (const row of rows) {
    const id = Number(row.material_id);
    const expectedUnit = unitByMaterial.get(id);
    if (!expectedUnit) continue;

    const hasDifferentUnit = row.stock_unit && normalizedLabel(row.stock_unit) !== normalizedLabel(expectedUnit);
    const coverage = hasDifferentUnit ? 'unit_mismatch' : row.coverage;
    const entry = result[id] || { quantity: 0, sold: 0, coverage: 'exact' };
    if (coverage === 'unit_mismatch' || coverage === 'legacy_unallocated') {
      if (entry.coverage !== 'unit_mismatch') entry.coverage = coverage;
    } else {
      entry.quantity += Number(row.expected_qty) || 0;
      entry.sold += Number(row.total_sold) || 0;
      if (coverage === 'legacy_period' && entry.coverage === 'exact') entry.coverage = coverage;
    }
    result[id] = entry;
  }
  return result;
}

export function hasComparableExpectedQuantity(entry) {
  return entry?.coverage === 'exact' || entry?.coverage === 'legacy_period';
}

export function calculatePosUsageGap(actualOutStockQty, theoreticalStockQty) {
  if (theoreticalStockQty == null) return null;
  return Number((actualOutStockQty - theoreticalStockQty).toFixed(6));
}

export function expectedUsageCoverageLabel(coverage) {
  const labels = {
    exact: 'Teori bertanggal',
    legacy_period: 'Teori periode',
    legacy_unallocated: 'Teori hanya tersedia untuk periode penuh',
    unit_mismatch: 'Satuan teori berbeda dari stok',
  };
  return labels[coverage] || 'Belum ada data teori';
}

export function getJakartaDayBounds(date) {
  const start = new Date(date + 'T00:00:00+07:00');
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return { start: start.toISOString(), end: end.toISOString() };
}
