import {
  convertMaterialQuantity,
  describeMaterialPack,
  getQuantityUnit,
  getScopedConversionRows,
  isPackageUnit,
  normalizeQuantityUnit,
  parsePackDefinition,
  unitFactorsMatch,
} from './quantityUnits.js';

export const normalizeUnitToken = normalizeQuantityUnit;
export const parsePackSize = (fullPack) => parsePackDefinition(fullPack)?.contentQty ?? 0;
export const isPackUnitConsistent = (unit, fullPack) =>
  describeMaterialPack({ unit, full_pack: fullPack })?.compatible ?? false;

export function parseStructuredFullPack(fullPack) {
  const pack = parsePackDefinition(fullPack);
  return pack?.packLabel ? { packLabel: pack.packLabel, contentQty: pack.contentQty, contentUnit: pack.contentUnit } : null;
}

export function formatCleanFullPackLabel(fullPack, materialUnit) {
  const text = String(fullPack || '').split('/')[0].trim();
  const unit = String(materialUnit || 'pck').trim();
  const structured = parseStructuredFullPack(text);
  if (structured?.contentUnit) {
    return `${structured.packLabel} = ${structured.contentQty} ${structured.contentUnit}`;
  }
  return text ? `${text} / ${unit}` : unit;
}

export function getPackUnitInfo(fullPack, materialUnit) {
  const stockUnit = normalizeQuantityUnit(materialUnit);
  const pack = describeMaterialPack({ full_pack: fullPack, unit: materialUnit });
  return {
    packUnitLabel: pack?.packUnit || stockUnit,
    contentUnit: pack?.contentUnit || stockUnit,
  };
}

export function resolvePackInfo(fullPack, materialUnit) {
  const pack = describeMaterialPack({ unit: materialUnit, full_pack: fullPack });
  return {
    size: pack?.compatible ? pack.contentQty : 0,
    unit: pack?.contentUnit || normalizeQuantityUnit(materialUnit),
    consistent: pack?.compatible ?? false,
  };
}

function getPackPriceConversion(material, unitConversionMap, pack) {
  const stockUnit = normalizeQuantityUnit(material?.unit);
  const quantityUnit = getQuantityUnit(stockUnit);
  if (material?.unit_price_basis === 'stock_unit' ||
      (!String(material?.full_pack ?? '').trim() && quantityUnit?.baseUnit === stockUnit)) {
    return { size: 1, contentUnit: stockUnit, packUnit: stockUnit, source: 'stock_unit' };
  }

  if (pack) {
    const verified = convertMaterialQuantity(material, pack.contentQty, pack.contentUnit, stockUnit, unitConversionMap);
    if (!verified.resolved) return { reason: verified.reason };

    // Legacy physical labels such as "kg = 200 gr" describe the price pack;
    // the standard kilogram remains 1000 gr for stock input.
    if (pack.compatible && (isPackageUnit(pack.packUnit) ||
        (pack.packLabel && getQuantityUnit(pack.packUnit)?.family === 'COUNT')) &&
        pack.packUnit !== pack.contentUnit) {
      const packContents = convertMaterialQuantity(material, 1, pack.packUnit, pack.contentUnit, unitConversionMap);
      if (!packContents.resolved) return { reason: packContents.reason };
    }
  }

  const legacyFactor = Number(material?.id == null ? null : unitConversionMap?.get(material.id));
  if (Number.isFinite(legacyFactor) && legacyFactor > 0) {
    const matchesPackSize = pack && unitFactorsMatch(legacyFactor, pack.contentQty);
    const size = legacyFactor < 1 && !matchesPackSize ? 1 / legacyFactor : legacyFactor;
    if (pack && !unitFactorsMatch(size, pack.contentQty)) {
      return { reason: 'Faktor konversi tidak sama dengan isi kemasan.' };
    }
    return { size, contentUnit: pack?.contentUnit || stockUnit, packUnit: pack?.packUnit || stockUnit, source: 'unit_conversions' };
  }

  if (pack) {
    return { size: pack.contentQty, contentUnit: pack.contentUnit, packUnit: pack.packUnit, source: 'full_pack' };
  }

  if (isPackageUnit(stockUnit)) {
    const rows = getScopedConversionRows(material, unitConversionMap);
    const contents = new Set(rows.flatMap((row) => {
      const from = normalizeQuantityUnit(row.from_unit);
      const to = normalizeQuantityUnit(row.to_unit);
      const content = from === stockUnit ? to : to === stockUnit ? from : null;
      return getQuantityUnit(content)?.baseUnit || [];
    }));
    if (contents.size === 1) {
      const [contentUnit] = contents;
      const converted = convertMaterialQuantity(material, 1, stockUnit, contentUnit, unitConversionMap);
      if (converted.resolved) {
        return { size: converted.qty, contentUnit, packUnit: stockUnit, source: 'unit_conversions' };
      }
      return { reason: converted.reason };
    }
  }

  return { reason: 'Full Pack tidak bisa dibaca.' };
}

export function getMaterialPackPrice(material) {
  const prepPackCost = Number(material?.avg_cost);
  if (material?.is_prep_output === true && Number.isFinite(prepPackCost) && prepPackCost > 0) {
    return prepPackCost;
  }
  return Number(material?.new_price) > 0 ? Number(material.new_price) : Number(material?.price ?? 0);
}

export function getUnitPrice(material, unitConversionMap) {
  const price = getMaterialPackPrice(material);
  const pack = describeMaterialPack(material);
  const basis = getPackPriceConversion(material, unitConversionMap, pack);

  if (!basis.reason && Number.isFinite(price) && price >= 0 && basis.size > 0) {
    return {
      unitPrice: price / basis.size,
      resolved: true,
      source: basis.source,
      packSize: basis.size,
      packUnitLabel: basis.packUnit,
      contentUnit: basis.contentUnit,
    };
  }

  return {
    unitPrice: 0,
    resolved: false,
    source: 'unresolved',
    packSize: 0,
    reason: `${material?.name ?? material?.id ?? 'Bahan'}: ${basis.reason || 'harga tidak valid.'}`,
  };
}

export function calculateIngredientCostResult(material, qtyInUse, recipeUnit, unitConversionMap) {
  const basis = getUnitPrice(material, unitConversionMap);
  if (!basis.resolved) return { amount: 0, resolved: false, reason: basis.reason };

  const from = normalizeQuantityUnit(recipeUnit || material?.unit);
  const amountInPack = from === basis.packUnitLabel && basis.packUnitLabel !== basis.contentUnit;
  const converted = amountInPack && basis.source === 'unit_conversions' && !describeMaterialPack(material)
    ? { qty: Number(qtyInUse) * basis.packSize, resolved: true }
    : convertMaterialQuantity(material, qtyInUse, from, basis.contentUnit, unitConversionMap);
  if (!converted.resolved) return { amount: 0, resolved: false, reason: converted.reason };

  const amount = Math.round(converted.qty * basis.unitPrice);
  return Number.isFinite(amount)
    ? { amount, resolved: true }
    : { amount: 0, resolved: false, reason: 'Biaya tidak dapat dihitung.' };
}

export function calculateIngredientCost(material, qtyInUse, recipeUnit, unitConversionMap) {
  return calculateIngredientCostResult(material, qtyInUse, recipeUnit, unitConversionMap).amount;
}

export function convertQtyToStockUnit(material, qty, fromUnit, unitConversionMap) {
  return convertMaterialQuantity(material, qty, fromUnit || material?.unit, material?.unit, unitConversionMap);
}

export const formatIDR = (value) => {
  const num = Math.round(Number(value) || 0);
  if (isNaN(num)) return 'Rp 0';
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(num);
};

export const calculatePhysicalUsage = (stockAwal, pembelian, stockAkhir) => {
  return Math.round((Number(stockAwal || 0) + Number(pembelian || 0)) - Number(stockAkhir || 0));
};

export const calculateVariance = (posUsage, physicalUsage) => {
  return Math.round(Number(posUsage || 0) - Number(physicalUsage || 0));
};

export const calculateHppPercentage = (totalPemakaian, totalPenjualan) => {
  const pemakaian = Number(totalPemakaian || 0);
  const penjualan = Number(totalPenjualan || 0);
  if (penjualan === 0) return 0;
  return (pemakaian / penjualan) * 100;
};

// ═══════════════════════════════════════════════════════════════════
// RECIPE PRICING ENGINE
// ═══════════════════════════════════════════════════════════════════

export function getRecipeCost(ingredients, resolveMaterial, unitConversionMap, fixCostPct) {
  if (!ingredients.length) return { resolved: false, reason: 'Resep belum memiliki bahan.' };
  let subtotal = 0;
  for (const ingredient of ingredients) {
    const material = resolveMaterial(ingredient);
    if (!material) return { resolved: false, reason: `Bahan ${ingredient.item_name || ''} tidak ditemukan.` };
    const cost = calculateIngredientCostResult(material, ingredient.qty_in_use, ingredient.unit, unitConversionMap);
    if (!cost.resolved) return cost;
    subtotal += cost.amount;
  }
  return { resolved: true, ...computeRecipeCosts({ subtotal, fixCostPct }) };
}

export const DEFAULT_FIX_COST_PCT = 0.05;
export const DEFAULT_ROUNDING_DIRECTION = 'down';
export const DEFAULT_ROUNDING_INCREMENT = 1;
export const DEFAULT_PRICE_ADJUSTMENT = 0;

export function roundSellingPrice(rawPrice, direction = DEFAULT_ROUNDING_DIRECTION, increment = DEFAULT_ROUNDING_INCREMENT) {
  const raw = Number(rawPrice) || 0;
  if (raw <= 0) return 0;
  const inc = Number(increment);
  if (!inc || inc <= 0) return Math.round(raw);
  if (direction === 'up') return Math.ceil(raw / inc) * inc;
  if (direction === 'nearest') return Math.round(raw / inc) * inc;
  return Math.floor(raw / inc) * inc;
}

export function computeRecipeCosts({
  subtotal = 0,
  fixCostPct = DEFAULT_FIX_COST_PCT,
  targetFoodCostPct = 0,
  foodCostPct = 0,
  roundingDirection = DEFAULT_ROUNDING_DIRECTION,
  roundingIncrement = DEFAULT_ROUNDING_INCREMENT,
  priceAdjustment = DEFAULT_PRICE_ADJUSTMENT,
} = {}) {
  const sub = Math.max(0, Math.round(Number(subtotal) || 0));
  const fcPct = Math.max(0, Number(fixCostPct) || 0);
  const fixCost = Math.round(sub * fcPct);
  const basicCost = sub + fixCost;

  const targetPct = Number(targetFoodCostPct || foodCostPct) || 0;
  const rawSellingPrice = targetPct > 0 && basicCost > 0 ? basicCost / targetPct : 0;
  const roundedSellingPrice = rawSellingPrice > 0
    ? roundSellingPrice(rawSellingPrice, roundingDirection, roundingIncrement)
    : 0;
  const adj = Math.round(Number(priceAdjustment) || 0);
  const sellingPrice = roundedSellingPrice > 0 ? Math.max(0, roundedSellingPrice + adj) : 0;
  const actualFoodCostPct = sellingPrice > 0 ? basicCost / sellingPrice : 0;

  return {
    subtotal: sub,
    fixCost,
    basicCost,
    rawSellingPrice,
    sellingPriceRaw: rawSellingPrice,
    roundedSellingPrice,
    sellingPrice,
    sellingPriceFinal: sellingPrice,
    actualFoodCostPct,
  };
}

/**
 * Pesan bila jumlah barang PO tidak sah, atau null bila semuanya sah.
 * Angka 0 hanya sah bagi barang yang ditandai tidak datang (`not_arrived`), dan minimal satu barang harus datang.
 */
export function poItemQtyError(items) {
  const list = items || [];
  const names = list.flatMap((it, idx) => (parseFloat(it.qty) > 0 || (it.not_arrived && parseFloat(it.qty) === 0) ? [] : [it.item_name || `Item ${idx + 1}`]));
  if (names.length) return `Jumlah barang PO harus lebih dari 0: ${names.join(', ')}.`;
  if (list.length && list.every((it) => it.not_arrived)) return 'Minimal satu barang harus datang. Bila tidak ada, tutup checklist lalu pilih Reject.';
  return null;
}

/** Tulisan kolom "Datang" untuk satu baris PO; tanpa angka pesanan (belum diperiksa) hanya jumlahnya. */
export function poReceivedLabel({ qty, ordered_qty } = {}) {
  if (ordered_qty === null || ordered_qty === undefined) return String(qty);
  if (Number(qty) === 0) return 'Tidak datang';
  const short = Number((Number(ordered_qty) - Number(qty)).toFixed(3));
  return short > 0 ? `${qty} (kurang ${short})` : String(qty);
}
