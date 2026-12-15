export function indexUnitConversions(rows = []) {
  const byMaterial = new Map();
  for (const row of rows) {
    const materialId = Number(row.material_id);
    if (!Number.isSafeInteger(materialId) || materialId <= 0) continue;
    if (!byMaterial.has(materialId)) byMaterial.set(materialId, []);
    byMaterial.get(materialId).push(row);
  }
  return byMaterial;
}
