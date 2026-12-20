/**
 * Pencocokan nama bahan untuk impor Excel.
 *
 * Aturan keselamatan: hanya kecocokan persis (setelah huruf kecil + spasi dirapikan)
 * dan alias yang DIPILIH PENGGUNA yang dipetakan otomatis. Nama yang mirip hanya
 * menjadi saran; tidak pernah dipetakan tanpa konfirmasi, supaya salah ketik tidak
 * menulis ke SKU yang keliru.
 */

/** Skor minimum agar tombol "Terapkan saran terbaik" ikut memilih sebuah saran. */
export const BULK_ACCEPT_MIN_SCORE = 0.85;
/** Skor minimum agar sebuah bahan ditampilkan sebagai saran. */
export const SUGGESTION_MIN_SCORE = 0.65;

export function normalizeMaterialName(value) {
  return String(value ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
}

const compactKey = (value) => normalizeMaterialName(value).replace(/[^a-z0-9]/g, '');

function numberTokens(value) {
  return (normalizeMaterialName(value).match(/\d+(?:[.,]\d+)?/g) || []).map((t) => t.replace(',', '.'));
}

function bigrams(text) {
  const set = new Set();
  for (let i = 0; i < text.length - 1; i += 1) set.add(text.slice(i, i + 2));
  return set;
}

function dice(a, b) {
  const ba = bigrams(a);
  const bb = bigrams(b);
  if (ba.size === 0 || bb.size === 0) return 0;
  let shared = 0;
  ba.forEach((g) => { if (bb.has(g)) shared += 1; });
  return (2 * shared) / (ba.size + bb.size);
}

/** 0..1. 1 = sama persis; 0,98 = hanya beda spasi/tanda baca. */
export function scoreNameSimilarity(a, b) {
  const na = normalizeMaterialName(a);
  const nb = normalizeMaterialName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const ca = compactKey(a);
  const cb = compactKey(b);
  if (ca && ca === cb) return 0.98;

  let score = Math.max(dice(na, nb), dice(ca, cb));
  if (ca.length >= 4 && cb.length >= 4 && (ca.includes(cb) || cb.includes(ca))) score = Math.max(score, 0.8);

  // Kedua nama punya angka tetapi berbeda ("1 L" vs "200 ml") biasanya produk lain: turunkan skor.
  // Bila hanya satu sisi yang punya angka ("Coffee Bean" vs "Coffee Bean 50:50") itu perpanjangan nama.
  const ta = numberTokens(a);
  const tb = numberTokens(b);
  if (ta.length && tb.length && ta.join('|') !== tb.join('|')) score *= 0.75;
  return Math.min(score, 0.99);
}

/** Bahan master termirip untuk sebuah nama, skor tertinggi dulu. */
export function rankMaterialMatches(name, materials, { limit = 3, minScore = SUGGESTION_MIN_SCORE } = {}) {
  const seen = new Set();
  const ranked = [];
  (materials || []).forEach((material) => {
    const key = normalizeMaterialName(material?.name);
    if (!key || seen.has(key)) return; // nama ganda di master cukup satu saran
    seen.add(key);
    const score = scoreNameSimilarity(name, material.name);
    if (score >= minScore) ranked.push({ material, name: material.name, score });
  });
  ranked.sort((x, y) => y.score - x.score || x.name.localeCompare(y.name));
  return ranked.slice(0, limit);
}

/**
 * Pembuat pencari bahan. `aliases` = { [namaDiFileTernormalisasi]: namaDiMaster },
 * diisi dari pilihan pengguna di panel "Cocokkan nama".
 * Hasil: { material, matched: 'exact' | 'alias' | 'none', duplicates, suggestions }.
 * `duplicates` > 1 berarti master punya beberapa bahan bernama sama; yang pertama dipakai
 * dan pemanggil sebaiknya memberi peringatan.
 */
export function buildNameResolver(materials, aliases = {}) {
  const byName = new Map();
  (materials || []).forEach((material) => {
    const key = normalizeMaterialName(material?.name);
    if (!key) return;
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(material);
  });

  return function resolve(rawName) {
    const key = normalizeMaterialName(rawName);
    const exact = byName.get(key);
    if (exact) return { material: exact[0], matched: 'exact', duplicates: exact.length, suggestions: [] };

    const aliasTarget = aliases[key] ? byName.get(normalizeMaterialName(aliases[key])) : null;
    if (aliasTarget) return { material: aliasTarget[0], matched: 'alias', duplicates: aliasTarget.length, suggestions: [] };

    return { material: null, matched: 'none', duplicates: 0, suggestions: rankMaterialMatches(rawName, materials) };
  };
}

/**
 * Entri "resolusi" untuk panel BulkImport: satu baris yang butuh keputusan pengguna.
 * `key` = id pilihan; `rowKey` = nama file ternormalisasi (dipakai memilih baris yang diulang).
 * Entri satuan memakai key "unit:<nama>" supaya tidak menimpa pilihan nama pada baris yang sama.
 * `options[].value`: "map:<nama master>" | "new" | "factor:<angka>"; "" = belum dipilih.
 * `recommended` hanya diisi bila yakin (skor >= BULK_ACCEPT_MIN_SCORE).
 */
export function buildNameResolution(rawName, suggestions, { allowNew = false } = {}) {
  const options = suggestions.map((s) => ({
    value: `map:${s.name}`,
    label: `${s.name} (${Math.round(s.score * 100)}%)`,
    score: s.score,
  }));
  if (allowNew) options.push({ value: 'new', label: 'Daftarkan sebagai bahan baru' });
  const best = suggestions[0];
  return {
    key: normalizeMaterialName(rawName),
    rowKey: normalizeMaterialName(rawName),
    kind: 'name',
    title: String(rawName),
    detail: suggestions.length ? 'Nama belum sama dengan master. Pilih bahan yang dimaksud.' : 'Tidak ada bahan master yang mirip.',
    options,
    recommended: best && best.score >= BULK_ACCEPT_MIN_SCORE ? `map:${best.name}` : undefined,
  };
}

/** Pilihan pengguna ("map:<nama>") menjadi peta alias { namaFileTernormalisasi: namaMaster }. */
export function aliasesFromChoices(choices = {}) {
  const aliases = {};
  Object.entries(choices).forEach(([key, value]) => {
    if (typeof value === 'string' && value.startsWith('map:')) aliases[key] = value.slice(4);
  });
  return aliases;
}
