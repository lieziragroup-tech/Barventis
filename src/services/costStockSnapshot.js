// Stok awal dan stok akhir untuk rumus HPP (Stok Awal + Belanja - Stok Akhir).
// Keduanya harus menggambarkan akhir bulan yang benar dan lokasi yang sama; kalau tidak, HPP tidak dihitung.

/** Closing harian dianggap mewakili akhir periode bila tanggalnya dalam sekian hari terakhir. */
export const CLOSING_WINDOW_DAYS = 3;

export function monthBounds(year, month) {
  const prefix = `${year}-${String(month).padStart(2, '0')}`;
  return { start: `${prefix}-01`, end: `${prefix}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}` };
}

/** Rentang tanggal closing yang sah. Bulan berjalan dihitung mundur dari hari ini. */
export function closingWindow(year, month, today) {
  const { start, end } = monthBounds(year, month);
  const last = today < end ? today : end;
  const from = new Date(`${last}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - (CLOSING_WINDOW_DAYS - 1));
  const first = from.toISOString().slice(0, 10);
  return { from: first < start ? start : first, to: last };
}

export function valueByLocation(entries) {
  const totals = {};
  for (const entry of entries) totals[entry.location] = (totals[entry.location] || 0) + entry.value;
  return totals;
}

/** Gabungkan baris per lokasi menjadi satu baris per bahan untuk rincian dan ekspor. */
export function summarizeEntries(entries) {
  const byMaterial = {};
  for (const entry of entries) {
    const mat = entry.material || {};
    const row = byMaterial[entry.materialId] ||= {
      name: mat.name || `Material #${entry.materialId}`, category: mat.category || 'Lain-lain',
      unit: mat.unit || '-', full_pack: mat.full_pack || '-', systemQty: 0, physicalQty: 0, variance: 0,
      price: entry.unitCost, totalValuation: 0, valuationEstimated: false, supplier: mat.supplier || '-',
    };
    row.systemQty += entry.systemQty;
    row.physicalQty += entry.physicalQty;
    row.variance = row.physicalQty - row.systemQty;
    row.totalValuation += entry.value;
    row.valuationEstimated = row.valuationEstimated || entry.estimated;
  }
  const items = Object.values(byMaterial)
    .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  const categories = {};
  for (const item of items) categories[item.category] = (categories[item.category] || 0) + item.totalValuation;
  return {
    items,
    categories: Object.entries(categories).map(([name, value]) => ({ name, value: Number(value.toFixed(2)) })),
    total: entries.reduce((sum, entry) => sum + entry.value, 0),
  };
}

/**
 * null bila HPP layak dihitung. Selain itu: lokasi yang belum punya stok awal atau stok akhir.
 * Tanpa stok awal sama sekali, angka hitung mundur masih boleh tampil sebagai perkiraan asal ada
 * pemakaian harian; tanpa pemakaian, hasilnya pasti Rp0 dan menyesatkan.
 */
export function findMissingStock(openingEntries, closingEntries, hasDailyUsage) {
  const opening = valueByLocation(openingEntries);
  const closing = valueByLocation(closingEntries);
  const missing = (source, target) => Object.keys(source).filter(loc => source[loc] > 0 && !(loc in target)).sort();
  const missingClosing = closingEntries.length ? missing(opening, closing) : Object.keys(opening).sort();
  if (!closingEntries.length && !missingClosing.length) missingClosing.push('RESTO');
  let missingOpening = [];
  if (openingEntries.length) missingOpening = missing(closing, opening);
  else if (!hasDailyUsage) missingOpening = closingEntries.length ? Object.keys(closing).sort() : ['RESTO'];
  return missingOpening.length || missingClosing.length ? { opening: missingOpening, closing: missingClosing } : null;
}
