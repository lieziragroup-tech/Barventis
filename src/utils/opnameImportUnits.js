/**
 * Satuan kuantitas pada impor hasil opname.
 *
 * Pada workbook pemilik, "Harga x Sisa Stok = Total Price" berlaku di semua baris, jadi
 * satuan kuantitas ditentukan oleh satuan HARGA, bukan label kolom "Unit" (label sering
 * tidak jujur: "pck" untuk harga per pcs, "grm" untuk harga per kemasan). Fungsi ini memakai
 * label dan harga bersama-sama:
 *   - label dan harga sejalan  -> terima (konversi bila label berbeda dari satuan stok)
 *   - label tidak sejalan, tetapi harga cocok dengan harga per isi kemasan -> baca sebagai isi
 *   - tidak ada yang sejalan   -> tolak dengan alasan; jangan menebak ukuran
 */
import { convertMaterialQuantity, describeMaterialPack, normalizeQuantityUnit } from '../services/quantityUnits.js';

/** Selisih harga wajar bila satuan sama (harga naik/turun antar bulan). */
export const SAME_UNIT_PRICE_TOLERANCE = 0.25;
/** Harga per isi kemasan harus sangat dekat dengan harga kemasan / isi. */
export const PACK_CONTENT_PRICE_TOLERANCE = 0.08;

const round4 = (n) => Math.round(n * 10000) / 10000;
const rupiah = (n) => `Rp${Math.round(n).toLocaleString('id-ID')}`;
const relativeGap = (ratio, factor) => Math.abs(ratio / factor - 1);

/**
 * @param {object} args
 * @param {number|string} args.qty         jumlah fisik di file
 * @param {string} [args.fileUnit]         label satuan di file ("pck/grm" dibaca "pck")
 * @param {number|string} [args.filePrice] harga di file (per satuan kuantitas file)
 * @param {object} args.material           { name, unit, price (per satuan stok), full_pack, id, ... }
 * @param {Map} [args.unitConversionMap]
 * @returns {{ok:true, qty:number, factor:number, note:string|null, options:Array}
 *         | {ok:false, error:string, options:Array}}
 *   `options` = pilihan faktor yang masuk akal untuk dipilih manual oleh pengguna.
 */
export function resolveOpnameQuantity({ qty, fileUnit, filePrice, material, unitConversionMap }) {
  const quantity = Number(qty);
  if (!Number.isFinite(quantity) || quantity < 0) {
    return { ok: false, error: 'Jumlah fisik harus berupa angka tidak negatif.', options: [] };
  }

  // Nol tetap nol di satuan apa pun, jadi tidak perlu bukti satuan.
  if (quantity === 0) return { ok: true, qty: 0, factor: 1, note: null, options: [] };

  const name = material?.name || 'bahan';
  const stockUnit = normalizeQuantityUnit(material?.unit);
  const labelRaw = String(fileUnit ?? '').trim();
  const labelUnit = normalizeQuantityUnit(labelRaw);
  const masterPrice = Number(material?.price) || 0;
  const price = Number(filePrice) || 0;
  const ratio = price > 0 && masterPrice > 0 ? price / masterPrice : null;

  // Faktor menurut label: berapa satuan stok untuk 1 satuan di file.
  let labelFactor = null;
  if (!labelUnit || labelUnit === stockUnit) {
    labelFactor = 1;
  } else {
    const converted = convertMaterialQuantity(material, 1, labelUnit, stockUnit, unitConversionMap);
    if (converted.resolved) labelFactor = converted.qty;
  }

  // Faktor "isi kemasan": harga di file adalah harga per gr/ml/pcs di dalam kemasan.
  const pack = describeMaterialPack(material);
  const contentFactor = pack?.compatible && pack.packUnit === stockUnit && pack.contentQty > 1
    ? 1 / pack.contentQty
    : null;

  const candidates = [];
  const push = (factor, tolerance, source) => {
    if (factor === null || !(factor > 0)) return;
    if (candidates.some((c) => Math.abs(c.factor - factor) < 1e-9)) return;
    candidates.push({ factor, tolerance, source });
  };
  push(labelFactor, SAME_UNIT_PRICE_TOLERANCE, 'label');
  push(1, SAME_UNIT_PRICE_TOLERANCE, 'stok');
  push(contentFactor, PACK_CONTENT_PRICE_TOLERANCE, 'isi');

  // Pilihan manual untuk pengguna (tanpa duplikat), selalu termasuk "apa adanya".
  const options = candidates.map((c) => ({
    value: `factor:${c.factor}`,
    label: c.factor === 1
      ? `Angka sudah dalam satuan stok (${material?.unit}) tanpa konversi`
      : `Konversi x${round4(c.factor)} (${c.source === 'isi' ? 'harga per isi kemasan' : `${labelRaw || 'satuan file'} ke ${material?.unit}`})`,
  }));

  const accept = (candidate, note = null) => ({
    ok: true,
    qty: round4(quantity * candidate.factor),
    factor: candidate.factor,
    note,
    options,
  });

  // Tanpa bukti harga: hanya label yang bisa dipakai.
  if (ratio === null) {
    if (labelFactor === null) {
      return {
        ok: false,
        options,
        error: `Satuan "${labelRaw}" tidak bisa dikonversi ke satuan stok "${material?.unit}" untuk ${name}, dan tidak ada harga untuk memastikan. Isi jumlah fisik manual.`,
      };
    }
    if (labelFactor === 1) return accept({ factor: 1 });
    return accept({ factor: labelFactor }, `${name}: ${quantity} ${labelRaw} dikonversi menjadi ${round4(quantity * labelFactor)} ${material?.unit}.`);
  }

  // Dengan harga: pilih kandidat yang paling sejalan dengan rasio harga.
  const fitting = candidates
    .filter((c) => relativeGap(ratio, c.factor) <= c.tolerance)
    .sort((a, b) => relativeGap(ratio, a.factor) - relativeGap(ratio, b.factor));

  if (fitting.length === 0) {
    return {
      ok: false,
      options,
      error: `${name}: harga di file (${rupiah(price)} per ${labelRaw || 'satuan file'}) dan harga master (${rupiah(masterPrice)} per ${material?.unit}) tidak sejalan, sehingga satuan jumlah tidak dapat dipastikan. Periksa harga master atau isi jumlah fisik manual.`,
    };
  }

  const best = fitting[0];
  if (best.source === 'label') {
    if (best.factor === 1) return accept(best);
    return accept(best, `${name}: ${quantity} ${labelRaw} dikonversi menjadi ${round4(quantity * best.factor)} ${material?.unit} (harga sejalan).`);
  }
  if (best.source === 'isi') {
    return accept(best, `${name}: harga di file (${rupiah(price)}) setara harga per isi kemasan, jadi ${quantity} dibaca sebagai satuan isi dan dikonversi menjadi ${round4(quantity * best.factor)} ${material?.unit}.`);
  }
  // source 'stok' padahal label berbeda: label tidak dikenal/tidak sejalan, harga seperti satuan stok.
  return accept(best, `${name}: satuan "${labelRaw}" di file dibaca sebagai "${material?.unit}" karena harga sejalan dengan satuan stok.`);
}

/**
 * Pecah total fisik menjadi FULL (bagian utuh) dan BROKEN (pecahan). Jumlahnya tetap sama
 * dengan total, jadi mengedit Full atau Broken setelah impor tidak menghilangkan angka impor.
 * Pada workbook pemilik, bagian desimal (mis. 0,3 kemasan) memang kemasan yang sudah dibuka.
 */
export function splitFullBroken(total) {
  const value = Number(total);
  if (!Number.isFinite(value) || value <= 0) return { full: 0, broken: 0 };
  const full = Math.floor(value + 1e-9);
  const broken = round4(value - full);
  return { full, broken: broken < 0 ? 0 : broken };
}
