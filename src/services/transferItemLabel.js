// Nama + satuan baris kiriman antar cabang. Cabang penerima tidak bisa membaca baris bahan
// milik Central (RLS), jadi relasi `materials` bisa null; snapshot kolom (retest F-7) dipakai lebih dulu.
export function transferItemName(item, fallback = 'Bahan') {
  return String(item?.material_name || item?.materials?.name || '').trim() || fallback;
}

export function transferItemUnit(item, fallback = '') {
  return String(item?.unit || item?.materials?.unit || '').trim() || fallback;
}
