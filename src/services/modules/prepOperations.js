import { convertMaterialQuantity, describeMaterialPack, getQuantityUnit, normalizeQuantityUnit } from '../quantityUnits';

export const prepUnits = ['gr', 'kg', 'ml', 'L', 'pck', 'pcs', 'btl', 'can'];
export const unitsForPrep = (unit) => [...new Set([unit, ...prepUnits].filter(Boolean))];
export const NEW_PREP_MATERIAL = 'new';

export function prepOutputMeasurement(material, qty, unit, expiryDate, newName = '') {
  const newMaterialName = newName.trim();
  return { material: material || (newMaterialName ? { name: newMaterialName, unit } : null),
    qty, unit, expiryDate, newMaterialName };
}

export function prepMeasurement({ material, qty, unit }, conversionMap) {
  const quantity = Number(qty);
  if (!Number.isFinite(quantity) || quantity <= 0 || !material || !unit) return null;
  const input = getQuantityUnit(unit);
  if (input && input.family !== 'COUNT') return { qty: quantity * input.scale, unit: input.baseUnit };

  const inputUnit = normalizeQuantityUnit(unit);
  const pack = describeMaterialPack(material);
  if (pack?.compatible && pack.packUnit === inputUnit && getQuantityUnit(pack.contentUnit)) {
    const validated = convertMaterialQuantity(material, pack.contentQty, pack.contentUnit, material.unit, conversionMap);
    return validated.resolved ? { qty: quantity * pack.contentQty, unit: pack.contentUnit } : null;
  }

  const stock = getQuantityUnit(material.unit);
  if (stock) {
    const normalized = convertMaterialQuantity(material, quantity, unit, material.unit, conversionMap);
    if (normalized.resolved) return { qty: normalized.qty * stock.scale, unit: stock.baseUnit };
  }
  return input ? { qty: quantity, unit: input.baseUnit } : null;
}

export function prepYield(source, outputs, conversionMap) {
  const input = prepMeasurement(source, conversionMap);
  const pieces = outputs.map(output => prepMeasurement(output, conversionMap));
  if (!input || !pieces.length || pieces.some(piece => piece?.unit !== input.unit)) return null;
  const total = pieces.reduce((sum, piece) => sum + piece.qty, 0);
  return { percent: total / input.qty * 100, remaining: Math.max(0, input.qty - total), unit: input.unit };
}

function assertPrepQuantity({ material, qty, unit }, label, conversionMap) {
  if (!Number.isSafeInteger(Number(material?.id)) || Number(material.id) <= 0) {
    throw new Error(`Pilih ${label} terdaftar.`);
  }
  const amount = Number(qty);
  if (!Number.isFinite(amount) || amount <= 0 || !unit) throw new Error(`Isi jumlah dan satuan ${label}.`);
  const stock = convertMaterialQuantity(material, amount, unit, material.unit, conversionMap);
  if (!stock.resolved) throw new Error(`${material.name}: ${stock.reason}`);
  return amount;
}

export function buildPrepPayload({ kind, date, source, outputs, residueQty, residueUnit, processedInto, notes }, conversionMap) {
  const sourceQty = assertPrepQuantity(source, 'bahan asal', conversionMap);
  const minimumOutputs = kind === 'SPLIT' ? 2 : 1;
  if (outputs.length < minimumOutputs) throw new Error(`Pilih minimal ${minimumOutputs} hasil olahan.`);
  const targetIds = new Set([Number(source.material.id)]);
  const newNames = new Set();
  const targets = outputs.map((output, index) => {
    if (!output.material?.id && output.newMaterialName) {
      const name = output.newMaterialName;
      const key = name.toLowerCase();
      const qty = Number(output.qty);
      const unit = getQuantityUnit(output.unit);
      if (!Number.isFinite(qty) || qty <= 0 || !unit) {
        throw new Error(`${name}: isi jumlah serta satuan berat, volume, atau buah untuk bahan baru.`);
      }
      if (newNames.has(key) || key === source.material.name?.trim().toLowerCase()) {
        throw new Error('Bahan asal dan setiap hasil harus berbeda.');
      }
      newNames.add(key);
      return { material_id: null, new_material_name: name, qty, unit: unit.unit, expiry_date: output.expiryDate || null };
    }
    const qty = assertPrepQuantity(output, `hasil ke-${index + 1}`, conversionMap);
    const id = Number(output.material.id);
    if (targetIds.has(id)) throw new Error('Bahan asal dan setiap hasil harus berbeda.');
    targetIds.add(id);
    if (output.material.expiry_tracking_enabled && !output.expiryDate) {
      throw new Error(`Isi tanggal kedaluwarsa ${output.material.name}.`);
    }
    return { material_id: id, qty, unit: normalizeQuantityUnit(output.unit), expiry_date: output.expiryDate || null };
  });
  if (targets.length > 1) {
    const measurements = outputs.map(output => prepMeasurement(output, conversionMap));
    if (!measurements[0] || measurements.some(value => value?.unit !== measurements[0].unit)) {
      throw new Error('Semua hasil harus dapat disetarakan ke satu satuan ukur (gram, mL, atau pcs) untuk pembagian biaya.');
    }
  }
  const residue = Number(residueQty || 0);
  if (!Number.isFinite(residue) || residue < 0 || (residue > 0 && !residueUnit)) {
    throw new Error('Isi jumlah dan satuan ampas yang valid.');
  }
  return {
    kind, date, source_material_id: Number(source.material.id), source_qty: sourceQty,
    source_unit: normalizeQuantityUnit(source.unit), outputs: targets,
    residue_qty: residue, residue_unit: normalizeQuantityUnit(residueUnit || source.unit),
    processed_into: processedInto || null, notes: notes?.trim() || null,
  };
}

export function prepBatchHistory(row) {
  const snapshot = row.prep_data;
  if (!snapshot?.request_payload || !snapshot?.result) return null;
  const input = snapshot.request_payload;
  const result = snapshot.result;
  return {
    id: row.id,
    kind: snapshot.kind,
    date: snapshot.date,
    batchNumber: row.batch_number || result.batch_number,
    sourceName: snapshot.material_name || row.materials?.name,
    sourceQty: input.source_qty,
    sourceUnit: input.source_unit,
    actor: snapshot.actor_name,
    outputs: (result.outputs || []).map(output => {
      const original = input.outputs?.find(item => Number(item.material_id) === Number(output.material_id)
        || (item.new_material_name && item.new_material_name === output.material_name));
      return {
        name: output.material_name || `Bahan #${output.material_id}`,
        qty: original?.qty ?? output.stock_qty,
        unit: original?.unit || output.stock_unit,
        stockQty: output.stock_qty,
        stockUnit: output.stock_unit,
      };
    }),
    residueQty: input.residue_qty,
    residueUnit: input.residue_unit,
    yieldPercent: result.yield_pct,
  };
}

const photoMemo = new WeakMap();
const photoLimit = 300_000;

async function compressPhoto(file) {
  if (!file?.type?.startsWith('image/')) throw new Error('Pilih file foto yang valid.');
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Foto tidak dapat dibaca. Pilih kembali foto.'));
    reader.readAsDataURL(file);
  });
  const image = new Image();
  image.src = dataUrl;
  await image.decode().catch(() => { throw new Error('Format foto belum dapat dibaca. Gunakan JPG, PNG, atau WebP.'); });
  const scale = Math.min(1, 720 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Foto gagal disiapkan. Gunakan perangkat yang mendukung pemrosesan foto.');
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const photo = canvas.toDataURL('image/webp', 0.72);
  if (photo.length > photoLimit || !/^data:image\/(webp|png|jpeg);base64,/.test(photo)) {
    throw new Error('Foto terlalu besar atau tidak valid. Pilih foto yang lebih kecil.');
  }
  return photo;
}

export function preparePrepPhoto(file) {
  if (!file) return Promise.resolve(null);
  if (!photoMemo.has(file)) {
    photoMemo.set(file, compressPhoto(file).catch(error => {
      photoMemo.delete(file);
      throw error;
    }));
  }
  return photoMemo.get(file);
}
