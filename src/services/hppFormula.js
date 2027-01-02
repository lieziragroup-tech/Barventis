// Rumus baku HPP: Stok Awal + Belanja + Kiriman Masuk - Kiriman Keluar - Stok Akhir.
// Parameter `purchases` berisi belanja ditambah kiriman bersih. Nilai negatif tidak boleh disembunyikan sebagai
// Rp0 tanpa penjelasan (retest O-c): artinya stok akhir melebihi stok awal + belanja periode itu.
export function hppFormulaValue(opening, purchases, closing) {
  return (Number(opening) || 0) + (Number(purchases) || 0) - (Number(closing) || 0);
}

// Kiriman antar cabang memindahkan persediaan, jadi harus ikut rumus HPP cabang pengirim dan penerima.
// Transfer Central <-> Resto dalam satu cabang (type TRANSFER) tidak mengubah total stok cabang.
// Catatan lama tanpa source_module dikenali dari keterangan yang ditulis sistem.
const isInterBranch = (tx, type, module, notePrefix) => tx?.type === type
  && (tx.source_module === module || (!tx.source_module && String(tx.notes || '').startsWith(notePrefix)));

export function sumInterBranchTransfers(transactions) {
  let incoming = 0;
  let outgoing = 0;
  for (const tx of transactions || []) {
    const amount = Math.abs(Number(tx.amount) || 0);
    if (isInterBranch(tx, 'IN', 'inter_branch_receipt', 'Terima Antar Cabang (')) incoming += amount;
    else if (isInterBranch(tx, 'OUT', 'inter_branch_dispatch', 'Kirim Antar Cabang (')) outgoing += amount;
  }
  return { incoming, outgoing };
}

export function hppDeficit(opening, purchases, closing) {
  const raw = hppFormulaValue(opening, purchases, closing);
  return raw < 0 ? Math.abs(raw) : 0;
}

/** HPP dan rasio yang boleh ditampilkan dari metrics Biaya Bahan; null berarti belum bisa dihitung. */
export function hppResult(metrics) {
  if (metrics.hpp_missing_stock) return { status: 'missing', hpp: null, ratio: null };
  const stockAdded = (Number(metrics.purchases) || 0) + (Number(metrics.transfers_in) || 0) - (Number(metrics.transfers_out) || 0);
  if (hppDeficit(metrics.opening_stock, stockAdded, metrics.closing_stock) > 0) return { status: 'negative', hpp: null, ratio: null };
  return { status: 'ok', hpp: metrics.total_cogs, ratio: metrics.sales_revenue > 0 ? metrics.beverage_cost_pct : null };
}
