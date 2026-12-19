// Rumus baku HPP: Stok Awal + Belanja - Stok Akhir. Nilai negatif tidak boleh disembunyikan sebagai
// Rp0 tanpa penjelasan (retest O-c): artinya stok akhir melebihi stok awal + belanja periode itu.
export function hppFormulaValue(opening, purchases, closing) {
  return (Number(opening) || 0) + (Number(purchases) || 0) - (Number(closing) || 0);
}

export function hppDeficit(opening, purchases, closing) {
  const raw = hppFormulaValue(opening, purchases, closing);
  return raw < 0 ? Math.abs(raw) : 0;
}
