/**
 * Menerapkan baris impor hasil opname ke daftar item opname yang sedang berjalan.
 * Murni (tanpa state/React) supaya semua cabang keputusan bisa diuji.
 *
 * Nama: kecocokan persis atau alias pilihan pengguna ("map:<nama master>"); nama mirip hanya
 * menjadi saran. Satuan: label "Unit" dicek terhadap harga (resolveOpnameQuantity); yang tidak
 * pasti ditolak dengan pilihan faktor ("factor:<angka>", kunci "unit:<nama>").
 * FULL/BROKEN: total dipecah (utuh = Full, pecahan = Broken), jumlahnya tetap.
 */
import { resolveOpnameQuantity, splitFullBroken } from './opnameImportUnits.js';
import { buildNameResolver, buildNameResolution, aliasesFromChoices, normalizeMaterialName } from './materialNameMatch.js';

const round4 = (n) => Math.round(n * 10000) / 10000;

export function applyOpnameImportRows({ rows, items, stock = [], choices = {}, unitConversionMap }) {
  const resolveItem = buildNameResolver(items, aliasesFromChoices(choices));
  const updated = [...items];
  let success = 0;
  let failed = 0;
  const errors = [];
  const warnings = [];
  const resolutions = new Map();
  const warnedDuplicates = new Set();

  rows.forEach((row, i) => {
    const rawName = row.material_name || row['NAMA ITEM'] || '';
    const key = normalizeMaterialName(rawName);
    const found = resolveItem(rawName);

    if (!found.material) {
      failed += 1;
      errors.push({ row: rawName || `Baris ${i + 1}`, error: 'Nama item tidak ditemukan di sistem' });
      if (key && !resolutions.has(key)) resolutions.set(key, buildNameResolution(rawName, found.suggestions));
      return;
    }

    const idx = items.indexOf(found.material);
    const item = updated[idx];
    const qtyRaw = row.physical_qty !== undefined ? row.physical_qty : row['KUANTITI'];

    const unitChoice = choices[`unit:${key}`];
    let resolved;
    if (typeof unitChoice === 'string' && unitChoice.startsWith('factor:') && Number(unitChoice.slice(7)) > 0) {
      const factor = Number(unitChoice.slice(7));
      resolved = { ok: true, qty: round4(Number(qtyRaw || 0) * factor), note: `${item.name}: faktor x${round4(factor)} dipilih manual.` };
    } else {
      const source = stock.find((s) => s.id === item.id) || item;
      resolved = resolveOpnameQuantity({
        qty: qtyRaw || 0,
        fileUnit: row.UNIT ?? row.unit ?? '',
        filePrice: row.Price ?? row.price ?? 0,
        material: { ...source, name: item.name, unit: item.unit, price: item.price, full_pack: item.full_pack },
        unitConversionMap,
      });
    }

    if (!resolved.ok) {
      failed += 1;
      errors.push({ row: rawName, error: resolved.error });
      if (key && resolved.options?.length) {
        resolutions.set(`unit:${key}`, {
          key: `unit:${key}`, rowKey: key, kind: 'unit', title: rawName, detail: resolved.error, options: resolved.options,
        });
      }
      return;
    }

    const { full, broken } = splitFullBroken(resolved.qty);
    updated[idx] = {
      ...item,
      physical_qty: resolved.qty,
      full_count: full,
      broken_count: broken,
      notes: row.notes || row['SUPPLIER'] || item.notes || '',
    };
    success += 1;

    if (resolved.note) warnings.push(resolved.note);
    if (found.matched === 'alias') warnings.push(`"${rawName}" dipetakan ke "${item.name}" sesuai pilihan Anda.`);
    if (found.duplicates > 1 && !warnedDuplicates.has(item.name)) {
      warnedDuplicates.add(item.name);
      warnings.push(`Master memiliki ${found.duplicates} bahan bernama "${item.name}"; yang pertama dipakai.`);
    }
  });

  return { items: updated, success, failed, errors, warnings, resolutions: [...resolutions.values()] };
}
