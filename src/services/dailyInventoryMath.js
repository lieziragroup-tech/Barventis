import { convertMaterialQuantity, describeMaterialPack, getQuantityUnit } from './quantityUnits.js';

export function calculateClosingStockQty(material, fullQty, brokenQty, unitConversionMap) {
  const full = Number(fullQty ?? 0);
  const broken = Number(brokenQty ?? 0);
  if (!Number.isFinite(full) || !Number.isFinite(broken) || full < 0 || broken < 0) {
    throw new Error(`Kuantitas fisik untuk ${material?.name || 'bahan'} harus berupa angka tidak negatif.`);
  }

  const pack = describeMaterialPack(material);
  if (!pack && broken === 0) return full;
  if (pack) {
    const fullInStock = convertMaterialQuantity(material, full * pack.contentQty, pack.contentUnit, material.unit, unitConversionMap);
    const brokenUnit = getBrokenUnitLabel(material, unitConversionMap);
    const brokenInStock = convertMaterialQuantity(material, broken, brokenUnit, material.unit, unitConversionMap);
    if (fullInStock.resolved && brokenInStock.resolved) return fullInStock.qty + brokenInStock.qty;
  }
  throw new Error(`Konversi FULL/BROKEN untuk ${material?.name || 'bahan'} belum jelas. Periksa ukuran dan satuan kemasan.`);
}

export function calculateDailyInventoryMetrics({ opening = 0, incoming = 0, netMovement = null, out = 0, productionUsage = 0, waste = 0, closing = 0 }) {
  const openingQty = Number(opening) || 0;
  const incomingQty = Number(incoming) || 0;
  const outQty = Number(out) || 0;
  const productionUsageQty = Number(productionUsage) || 0;
  const wasteQty = Number(waste) || 0;
  const closingQty = Number(closing) || 0;
  // Net movement contains non-consumption movement only; production input is a separate internal conversion.
  // Preserve the simple legacy fallback when the ledger does not provide movements.
  const netMovementQty = netMovement !== null && netMovement !== undefined && Number.isFinite(Number(netMovement))
    ? Number(netMovement) : incomingQty;
  // Production input is an internal conversion into semi-finished stock, not final consumption.
  const stockBasedUsage = openingQty + netMovementQty - closingQty - wasteQty - productionUsageQty;

  return {
    actualUsage: outQty,
    stockBasedUsage,
    expectedClosing: openingQty + netMovementQty - outQty - productionUsageQty - wasteQty,
    unexplainedVariance: closingQty - (openingQty + netMovementQty - outQty - productionUsageQty - wasteQty),
    usageVariance: stockBasedUsage - outQty
  };
}

/**
 * The IN field in Daily Inventory shows the total for the day. Purchasing/transfer
 * receipts are already included as sourceInQty; only the difference is saved as
 * a manual IN, so a user cannot accidentally duplicate source receipts.
 */
export function manualInDeltaFromTotal(totalInInput, sourceInQty = 0) {
  if (totalInInput === '' || totalInInput === null || totalInInput === undefined) return '';
  const total = Number(totalInInput);
  const source = Number(sourceInQty) || 0;
  if (!Number.isFinite(total) || !Number.isFinite(source)) return Number.NaN;
  return Number((total - source).toFixed(4));
}

export function getLocalDateISO(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}


export function convertQtyToStockUnit(material, quantity, fromUnit, unitConversionMap) {
  const qty = Number(quantity);
  if (!Number.isFinite(qty) || qty < 0) {
    throw new Error(`Kuantitas untuk ${material?.name || 'material'} harus berupa angka tidak negatif.`);
  }
  if (qty === 0) return 0;

  const result = convertMaterialQuantity(material, qty, fromUnit || material?.unit, material?.unit, unitConversionMap);
  if (result.resolved) return result.qty;
  throw new Error(`${material?.name || 'Bahan'}: ${result.reason}`);
}

export function roundPostedStockQty(quantity) {
  const rounded = Math.round(quantity * 10000) / 10000;
  if (quantity > 0 && rounded === 0) {
    throw new Error('Kuantitas setelah konversi terlalu kecil untuk disimpan dalam satuan stok.');
  }
  return rounded;
}

export function getBrokenUnitLabel(material, unitConversionMap) {
  const pack = describeMaterialPack(material);
  if (pack && convertMaterialQuantity(material, 1, pack.contentUnit, material.unit, unitConversionMap).resolved) {
    // Legacy free-text packs presented BROKEN in their explicit unit, including L or kg.
    return pack.packLabel ? pack.contentUnit : pack.inputContentUnit;
  }
  return material?.unit || '';
}

export function isBrokenTrackingEnabled(material, unitConversionMap) {
  if (typeof material?.broken_tracking_enabled === 'boolean') return material.broken_tracking_enabled;
  const pack = describeMaterialPack(material);
  if (!getQuantityUnit(pack?.contentUnit)) return false;
  const stock = getQuantityUnit(material?.unit);
  const content = getQuantityUnit(getBrokenUnitLabel(material, unitConversionMap));
  const tracked = convertMaterialQuantity(material, pack.contentQty, pack.contentUnit, material.unit, unitConversionMap);
  return tracked.resolved && (stock?.unit !== content?.unit || tracked.qty > 1);
}

export function getStockUnitsPerPack(material, unitConversionMap) {
  return calculateClosingStockQty(material, 1, 0, unitConversionMap);
}

/** Infer FULL from book closing balance only; BROKEN is used solely for reconciliation. */
export function calculateInferredFullFromBroken(material, bookClosingQty, brokenQty, options = {}) {
  const tolerancePacks = Number(options.tolerancePacks ?? 0.005);
  const closing = Number(bookClosingQty);
  const broken = Number(brokenQty);
  if (!Number.isFinite(closing) || closing < -1e-8) {
    return { valid: false, fullQty: null, rawFullQty: null, brokenStockQty: null, physicalEquivalentQty: null, varianceQty: null, reason: 'Saldo stok akhir tidak valid.' };
  }

  // FULL is inferred from the book closing balance alone. In a no-movement day,
  // book closing is opening stock minus OUT. Valid IN/WASTE/transfer movements still
  // affect book closing so the inferred FULL and measured BROKEN can reconcile.
  // The weighed BROKEN value never affects the candidate FULL count.
  let packStockQty;
  try {
    packStockQty = getStockUnitsPerPack(material, options.unitConversionMap);
  } catch {
    packStockQty = null;
  }
  if (!Number.isFinite(packStockQty) || packStockQty <= 0) {
    return { valid: false, fullQty: null, rawFullQty: null, brokenStockQty: null, packStockQty: null, physicalEquivalentQty: null, varianceQty: null, reason: `Ukuran kemasan untuk ${material?.name || 'material'} belum valid.` };
  }
  const rawFullQty = closing / packStockQty;
  const fullQty = Math.max(0, Math.floor(rawFullQty + 1e-8));
  if (!Number.isFinite(broken) || broken < 0) {
    return { valid: false, fullQty, rawFullQty, brokenStockQty: null, packStockQty, physicalEquivalentQty: null, varianceQty: null, reason: 'Kuantitas BROKEN harus berupa angka tidak negatif.' };
  }

  let brokenStockQty;
  try {
    const brokenUnit = options.brokenUnit || getBrokenUnitLabel(material, options.unitConversionMap);
    brokenStockQty = convertQtyToStockUnit(material, broken, brokenUnit, options.unitConversionMap);
  } catch (error) {
    return { valid: false, fullQty, rawFullQty, brokenStockQty: null, packStockQty, physicalEquivalentQty: null, varianceQty: null, reason: error.message };
  }
  const physicalEquivalentQty = fullQty * packStockQty + brokenStockQty;
  const varianceQty = physicalEquivalentQty - closing;
  const toleranceQty = tolerancePacks * packStockQty;
  const brokenFitsOneOpenPack = brokenStockQty < packStockQty - 1e-8 || (brokenStockQty <= 1e-8 && closing <= 1e-8);
  const valid = brokenFitsOneOpenPack && Math.abs(varianceQty) <= toleranceQty;
  return {
    valid,
    fullQty,
    rawFullQty,
    brokenStockQty,
    packStockQty,
    physicalEquivalentQty,
    varianceQty: valid ? varianceQty : null,
    reason: valid ? null : (!brokenFitsOneOpenPack
      ? 'BROKEN harus kurang dari isi satu kemasan utuh; periksa satuan dan aturan satu lot terbuka.'
      : 'BROKEN hasil timbang tidak cocok dengan saldo akhir berdasarkan stok awal dan mutasi IN/OUT/WASTE. Periksa input dan penimbangan.'),
  };
}
