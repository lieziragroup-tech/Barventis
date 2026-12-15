const UNIT_FAMILIES = {
  MASS: { unit: 'gr', units: {
    mg: [0.001, 'milligram', 'milligrams'],
    gr: [1, 'g', 'grm', 'gram', 'grams'],
    kg: [1000, 'kilogram', 'kilograms'],
  } },
  VOLUME: { unit: 'ml', units: {
    ml: [1, 'milliliter', 'milliliters', 'millilitre', 'millilitres'],
    l: [1000, 'ltr', 'liter', 'litre', 'liters', 'litres'],
  } },
  COUNT: { unit: 'pcs', units: { pcs: [1, 'pc', 'piece', 'pieces', 'unit', 'units'] } },
};

const unitDefinitions = new Map();
for (const [family, { unit: baseUnit, units }] of Object.entries(UNIT_FAMILIES)) {
  for (const [unit, [scale, ...aliases]] of Object.entries(units)) {
    for (const alias of [unit, ...aliases]) unitDefinitions.set(alias, { unit, family, scale, baseUnit });
  }
}

const packageAliases = new Map(Object.entries({
  pack: 'pck', pak: 'pck', bottle: 'btl', botol: 'btl', karton: 'carton',
  crtn: 'carton', ctn: 'carton', dus: 'carton', box: 'carton', kaleng: 'can',
  drigen: 'jerigen',
}));
const packageUnits = new Set(['pck', 'btl', 'carton', 'case', 'can', 'galon', 'jerigen', 'sachet', 'jar', 'cup', 'bag', 'krat', '袋']);

export function normalizeQuantityUnit(value) {
  const token = String(value ?? '').split('/')[0].trim().toLowerCase().replace(/\.$/, '');
  return unitDefinitions.get(token)?.unit ?? packageAliases.get(token) ?? token;
}

export const getQuantityUnit = (value) => unitDefinitions.get(normalizeQuantityUnit(value)) ?? null;
export const isPackageUnit = (value) => packageUnits.has(normalizeQuantityUnit(value));

export function parsePackDefinition(fullPack) {
  const cleaned = String(fullPack ?? '').split('/')[0].trim();
  const pieces = cleaned.split('=');
  if (pieces.length > 2 || (pieces.length === 2 && !pieces[0].trim())) return null;
  const packLabel = pieces.length === 2 ? pieces[0].trim() : '';
  const amount = pieces.at(-1).trim().match(/^((?:\d+(?:\.\d+)?|\.\d+))\s*([a-z]+)?\.?$/i);
  if (!amount) return null;

  const unit = normalizeQuantityUnit(amount[2]);
  const definition = getQuantityUnit(unit);
  const contentQty = Number(amount[1]) * (definition?.scale ?? 1);
  if (!Number.isFinite(contentQty) || contentQty <= 0 || (unit && !definition && !isPackageUnit(unit))) return null;

  return { packLabel, contentQty, contentUnit: definition?.baseUnit ?? unit, inputContentUnit: unit };
}

export function describeMaterialPack(material) {
  const pack = parsePackDefinition(material?.full_pack);
  if (!pack?.contentUnit) return null;
  const stockUnit = normalizeQuantityUnit(material?.unit);
  const stock = getQuantityUnit(stockUnit);
  const content = getQuantityUnit(pack.contentUnit);
  const isDeclaredCountPackage = Boolean(pack.packLabel) && stock?.family === 'COUNT' &&
    ['MASS', 'VOLUME'].includes(content?.family);
  const packUnit = normalizeQuantityUnit(pack.packLabel) || stockUnit;
  const compatible = Boolean(stock && content && stock.family === content.family) ||
    (packUnit === stockUnit && (isPackageUnit(stockUnit) || isDeclaredCountPackage)) ||
    stockUnit === pack.contentUnit;

  return { ...pack, packUnit, compatible };
}

function standardMultiplier(from, to) {
  if (from === to) return 1;
  const fromDefinition = getQuantityUnit(from);
  const toDefinition = getQuantityUnit(to);
  if (fromDefinition && fromDefinition.family === toDefinition?.family) {
    return fromDefinition.scale / toDefinition.scale;
  }
  return null;
}

/** The database stores factor as the number of from units in one to unit. */
export function getScopedConversionRows(material, conversionMap) {
  const entry = material?.id == null ? null : conversionMap?.get(material.id);
  const rows = Array.isArray(entry) ? entry : entry && typeof entry === 'object' ? [entry] : [];
  return rows.filter((row) => {
    const factor = Number(row?.factor);
    return String(row?.material_id) === String(material.id) && Number.isFinite(factor) && factor > 0 &&
      (!row.tenant_id || row.tenant_id === material.tenant_id) &&
      (!row.branch_id || row.branch_id === material.branch_id);
  });
}

function multiplierFromPair(pair, from, to) {
  const toSource = standardMultiplier(from, pair.fromUnit);
  const fromTarget = standardMultiplier(pair.toUnit, to);
  if (toSource !== null && fromTarget !== null) return toSource * pair.factor * fromTarget;
  const toTarget = standardMultiplier(from, pair.toUnit);
  const fromSource = standardMultiplier(pair.fromUnit, to);
  if (toTarget !== null && fromSource !== null) return toTarget * fromSource / pair.factor;
  return null;
}

export const unitFactorsMatch = (a, b) => Math.abs(a - b) <= 1e-8 * Math.max(Math.abs(a), Math.abs(b));

export function convertMaterialQuantity(material, value, fromUnit, toUnit, conversionMap) {
  const input = Number(value ?? 0);
  const from = normalizeQuantityUnit(fromUnit);
  const to = normalizeQuantityUnit(toUnit);
  const invalid = (reason) => ({ qty: null, resolved: false, reason });
  if (!Number.isFinite(input) || !from || !to) {
    return invalid('Isi kuantitas dan satuan yang valid.');
  }

  const resultFor = (factor) => {
    const qty = input * factor;
    return Number.isFinite(qty)
      ? { qty, resolved: true }
      : invalid('Kuantitas setelah dikonversi berada di luar batas angka.');
  };
  const standard = standardMultiplier(from, to);
  if (standard !== null) return resultFor(standard);

  const pack = describeMaterialPack(material);
  const matchingFactors = [];
  if (pack?.compatible) {
    matchingFactors.push(multiplierFromPair({
      fromUnit: pack.packUnit,
      toUnit: pack.contentUnit,
      factor: pack.contentQty,
    }, from, to));
  }

  for (const row of getScopedConversionRows(material, conversionMap)) {
    matchingFactors.push(multiplierFromPair({
      fromUnit: normalizeQuantityUnit(row.from_unit),
      toUnit: normalizeQuantityUnit(row.to_unit),
      factor: 1 / Number(row.factor),
    }, from, to));
  }

  const factors = matchingFactors.filter((multiplier) => multiplier !== null);
  if (!factors.length) return invalid(`Konversi satuan ${from} ke ${to} tidak tersedia.`);
  if (factors.some((multiplier) => !unitFactorsMatch(multiplier, factors[0]))) {
    return invalid(`Data konversi satuan ${from} ke ${to} tidak konsisten.`);
  }
  return resultFor(factors[0]);
}
