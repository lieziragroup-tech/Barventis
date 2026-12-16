export function mergeWasteRowsById(currentRows, fetchedRows, canceledIds = new Set()) {
  if (canceledIds.size) currentRows = currentRows.filter(row => !canceledIds.has(row.id));
  const knownIds = new Set(currentRows.map(row => row.id));
  const additions = [];

  for (const row of fetchedRows) {
    if (!row.id || knownIds.has(row.id) || canceledIds.has(row.id)) continue;
    knownIds.add(row.id);
    additions.push(row);
  }

  return additions.length ? [...currentRows, ...additions] : currentRows;
}

export function wasteLogDayKey(materialId, date, location) {
  return `${materialId}|${String(date || '').slice(0, 10)}|${String(location || 'RESTO').toUpperCase()}`;
}

export function productionResidueRows(batches) {
  return batches
    .filter(batch => batch.batch_id && Number(batch.residue_qty) > 0 && batch.residue_unit)
    .map(batch => ({
      id: `prep-residue-${batch.batch_id}`,
      nama_barang: batch.material_name,
      kemasan: '-',
      jumlah: `${batch.residue_qty} ${batch.residue_unit}`,
      masa_expired: ['Ampas produksi', batch.batch_number || batch.batch_id, batch.production_date, batch.location].filter(Boolean).join(' · '),
      harga: 0,
      total_harga: 0,
      photo_url: batch.photo_evidence_url || '',
    }));
}

export function mergeBreakageRowsById(currentRows, fetchedRows, canceledIds) {
  const loggedRows = fetchedRows.filter(row => String(row.id || '').startsWith('wl-b-'));
  const active = mergeWasteRowsById(currentRows, loggedRows, canceledIds);
  const assetMatchKey = row => `${String(row.nama_barang || '').toLowerCase()}|${row.tanggal}|${String(row.nama_karyawan || '').toLowerCase()}`;
  const existingKeys = new Set(active.map(assetMatchKey));
  const assetRows = fetchedRows.filter(row => String(row.id || '').startsWith('ao-b-') && !existingKeys.has(assetMatchKey(row)));
  return mergeWasteRowsById(active, assetRows);
}
