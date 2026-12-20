/**
 * Pemeriksaan baris impor Pembelian Harian yang tidak mengubah angka: TOTAL tertulis vs
 * QTY x harga, dan satuan di file vs satuan master. Murni agar bisa diuji.
 */
import { convertMaterialQuantity, normalizeQuantityUnit } from '../services/quantityUnits.js';

/** null bila TOTAL kosong/0 atau selisih <= Rp1 (pembulatan). */
export function detectTotalMismatch({ writtenTotal, qty, unitPrice, name, date }) {
  const written = Number(writtenTotal) || 0;
  const computed = Number(qty) * Number(unitPrice);
  if (!(written > 0) || !Number.isFinite(computed)) return null;
  if (Math.abs(written - computed) <= 1) return null;
  return { name, date, written, computed };
}

/** Baris peringatan: ringkasan dulu, lalu paling banyak `limit` rincian. */
export function summarizeTotalMismatches(mismatches, formatIDR, limit = 10) {
  if (!mismatches.length) return [];
  const net = mismatches.reduce((sum, m) => sum + (m.computed - m.written), 0);
  const shown = mismatches.slice(0, limit).map((m) =>
    `${m.name} (${m.date}): TOTAL di file ${formatIDR(m.written)}, QTY x harga ${formatIDR(m.computed)}`);
  return [
    `${mismatches.length} baris: kolom TOTAL di file tidak sama dengan QTY x harga (QTY x harga lebih ${net >= 0 ? 'besar' : 'kecil'} ${formatIDR(Math.abs(net))} secara bersih). Sistem memakai QTY x harga. Pastikan mana yang benar: kuantitas, harga, atau total.`,
    ...shown,
    ...(mismatches.length > shown.length ? [`…dan ${mismatches.length - shown.length} baris lain.`] : []),
  ];
}

/**
 * Satuan untuk keranjang: satuan file bila sama/bisa dikonversi ke satuan master, selain itu
 * satuan master (backend menolak satuan yang tidak bisa dikonversi) dengan peringatan.
 */
export function resolvePurchaseUnit({ material, unitLabel, unitConversionMap }) {
  const label = String(unitLabel ?? '').trim();
  if (!label) return { unit: material.unit, warning: null };
  if (normalizeQuantityUnit(label) === normalizeQuantityUnit(material.unit)) return { unit: label, warning: null };
  const conversion = convertMaterialQuantity(material, 1, label, material.unit, unitConversionMap);
  if (conversion.resolved) return { unit: label, warning: null };
  return {
    unit: material.unit,
    warning: `${material.name}: satuan "${label}" di file tidak bisa dikonversi ke satuan master "${material.unit}", jadi dicatat dalam "${material.unit}". Cek qty dan harga di keranjang sebelum Simpan.`,
  };
}
