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
 * Satuan untuk keranjang. Satuan file yang sama atau bisa dikonversi ke satuan master dipakai apa adanya.
 * Satuan yang tidak bisa dikonversi (mis. "Carton" untuk bahan master "pck") TIDAK ditebak dan TIDAK
 * hanya diganti labelnya, karena qty dan harga di file masih dalam satuan file: 3 Carton @236.868
 * dicatat sebagai 3 pck @236.868 berarti stok kurang 12x dan harga nota per pck salah. Hasilnya
 * `needsDecision` dengan pilihan faktor (1 satuan file = N satuan master); setelah pengguna memilih
 * (`choice` = "factor:<N>") qty dikali N dan harga dibagi N, sehingga total rupiah tetap.
 */
export function resolvePurchaseUnit({ material, unitLabel, unitConversionMap, unitPrice, choice }) {
  const label = String(unitLabel ?? '').trim();
  if (!label) return { unit: material.unit, factor: 1, warning: null };
  if (normalizeQuantityUnit(label) === normalizeQuantityUnit(material.unit)) return { unit: label, factor: 1, warning: null };
  const conversion = convertMaterialQuantity(material, 1, label, material.unit, unitConversionMap);
  if (conversion.resolved) return { unit: label, factor: 1, warning: null };

  const chosen = typeof choice === 'string' ? /^factor:(\d+(?:\.\d+)?)$/.exec(choice) : null;
  const factor = chosen ? Number(chosen[1]) : 0;
  if (factor > 0) {
    return {
      unit: material.unit,
      factor,
      warning: `${material.name}: 1 "${label}" dibaca sebagai ${factor} ${material.unit} sesuai pilihan Anda (qty dikali ${factor}, harga dibagi ${factor}).`,
    };
  }

  const options = [];
  const masterPrice = Number(material.price) || 0;
  const filePrice = Number(unitPrice) || 0;
  if (masterPrice > 0 && filePrice > 0) {
    const ratio = filePrice / masterPrice;
    const rounded = Math.round(ratio);
    if (rounded >= 2 && rounded <= 1000 && Math.abs(ratio - rounded) / rounded <= 0.05) {
      options.push({ value: `factor:${rounded}`, label: `1 ${label} = ${rounded} ${material.unit} (harga file ${ratio.toFixed(2)}x harga master)` });
    }
  }
  options.push({ value: 'factor:1', label: `1 ${label} = 1 ${material.unit} (qty dan harga dipakai apa adanya)` });
  return {
    unit: material.unit,
    factor: 1,
    warning: null,
    needsDecision: true,
    options,
    detail: `Satuan "${label}" tidak bisa dikonversi ke satuan master "${material.unit}". Pilih cara membacanya.`,
  };
}

export const PRICE_DEVIATION_THRESHOLD = 0.25;

/**
 * Harga satuan keranjang dinyatakan per satuan master (bahan dibeli dalam "gr" tetapi master "kg"
 * dibandingkan setelah dikonversi). null bila tidak bisa dikonversi.
 */
export function pricePerMasterUnit({ material, cartUnit, cartUnitPrice, unitConversionMap }) {
  const price = Number(cartUnitPrice);
  if (!Number.isFinite(price)) return null;
  if (normalizeQuantityUnit(cartUnit) === normalizeQuantityUnit(material.unit)) return price;
  const conversion = convertMaterialQuantity(material, 1, cartUnit, material.unit, unitConversionMap);
  if (!conversion.resolved || !(conversion.qty > 0)) return null;
  return price / conversion.qty;
}

/**
 * Selisih harga bisa menandakan beda kemasan, salah satuan, atau salah ketik pada nota.
 * null bila harga master/file kosong atau selisih <= threshold.
 */
export function detectPriceDeviation({ name, date, filePrice, masterPrice, threshold = PRICE_DEVIATION_THRESHOLD }) {
  const file = Number(filePrice) || 0;
  const master = Number(masterPrice) || 0;
  if (!(file > 0) || !(master > 0)) return null;
  const change = (file - master) / master;
  if (Math.abs(change) <= threshold) return null;
  return { name, date, filePrice: file, masterPrice: master, change };
}

/** Baris peringatan: ringkasan dulu, lalu paling banyak `limit` rincian (terbesar dulu). */
export function summarizePriceDeviations(deviations, formatIDR, limit = 10) {
  if (!deviations.length) return [];
  const sorted = [...deviations].sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  const shown = sorted.slice(0, limit).map((d) =>
    `${d.name} (${d.date}): harga file ${formatIDR(d.filePrice)}, harga master ${formatIDR(d.masterPrice)} (${d.change >= 0 ? '+' : '-'}${Math.round(Math.abs(d.change) * 100)}%)`);
  return [
    `${deviations.length} baris memiliki selisih harga lebih dari ${Math.round(PRICE_DEVIATION_THRESHOLD * 100)}% terhadap master. Periksa kemasan, satuan, dan harga nota sebelum menyimpan. Ubah harga master melalui menu Master Bahan.`,
    ...shown,
    ...(sorted.length > shown.length ? [`…dan ${sorted.length - shown.length} baris lain.`] : []),
  ];
}

/**
 * Bahan yang dilacak kedaluwarsanya (FEFO) harus punya tanggal expired saat dibeli; tanpa itu stok
 * masuk tanpa lot dan bahan ditandai "perlu rekonsiliasi lot". Mengembalikan item keranjang yang
 * belum punya tanggal expired padahal bahannya dilacak.
 */
export function findMissingExpiry(cart) {
  return (Array.isArray(cart) ? cart : []).filter(
    (item) => item && item.expiry_required && !String(item.expiry_date || '').trim()
  );
}
