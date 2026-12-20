// Tampilan Stock Ledger & panel Proses PO (keputusan Owner 20 Des 2026, observasi O-a).

export function defaultStockLocationForRole(role) {
  return String(role || '').trim().toLowerCase() === 'central' ? 'CENTRAL' : 'RESTO';
}

// rows: baris material_location_costs { material_id, location, average_unit_cost }.
// WAC <= 0 dianggap belum ada (sama dengan aturan dispatch: fallback ke harga terakhir).
export function buildLocationCostMap(rows) {
  const map = {};
  for (const row of rows || []) {
    const wac = Number(row?.average_unit_cost) || 0;
    if (wac <= 0 || row?.material_id == null || !row?.location) continue;
    (map[row.material_id] ||= {})[row.location] = wac;
  }
  return map;
}

export function ledgerPriceView(item, costMap, location) {
  const last = Number(item?.new_price) > 0 ? Number(item.new_price) : Number(item?.price || 0);
  const wac = (location === 'CENTRAL' || location === 'RESTO') ? (costMap?.[item?.id]?.[location] ?? null) : null;
  return { last, wac };
}

// Stok untuk satu baris PO. PO Central hanya menampilkan stok gudang Central; PO Resto menampilkan
// stok Resto dan Central (informasi untuk memutuskan belanja atau minta transfer).
export function poStockView(mat, poLocation) {
  if (!mat) return null;
  const central = Number(mat.qty_central || 0);
  const resto = Number(mat.qty_resto || 0);
  const min = Number(mat.min_stock || 5);
  if (String(poLocation || '').toUpperCase() === 'CENTRAL') {
    return { resto: null, central, total: central, min };
  }
  return { resto, central, total: resto + central, min };
}
