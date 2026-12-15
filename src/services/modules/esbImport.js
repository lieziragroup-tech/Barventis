import { calculateIngredientCostResult, convertQtyToStockUnit } from '../costUtils.js';

const normalize = value => String(value || '').trim().toLowerCase();
const sourceCategory = item => item.source_category ?? item.category;
export const esbMenuKey = item => JSON.stringify([normalize(item.menu_code), normalize(item.menu_name), normalize(sourceCategory(item))]);
export const esbTargets = (recipes, materials) => [
  ...recipes.map(recipe => ({ id: recipe.id, name: recipe.menu_name, category: recipe.category, kind: 'recipe' })),
  ...materials.map(material => ({ id: material.id, name: material.name, category: material.category, kind: 'material' }))
];

function uniqueIndex(records, field) {
  const index = new Map();
  for (const record of records) {
    const key = normalize(record[field]);
    if (key) index.set(key, index.has(key) ? null : record);
  }
  return index;
}

export function esbTargetLookup(recipes, materials) {
  const byCode = uniqueIndex(recipes, 'pos_code');
  const byName = uniqueIndex(recipes, 'menu_name');
  const materialsByName = uniqueIndex(materials, 'name');
  const recipeById = new Map(recipes.map(recipe => [String(recipe.id), recipe]));
  const materialById = new Map(materials.map(material => [String(material.id), material]));
  return function lookup(item, decision) {
    if (decision?.type === 'ignore' || decision?.type === 'new') return {};
    if (decision?.type === 'map') {
      return decision.target?.kind === 'recipe'
        ? { recipe: recipeById.get(String(decision.target.id)) }
        : { material: materialById.get(String(decision.target?.id)) };
    }
    const key = normalize(item.menu_name);
    const recipeByCode = byCode.get(normalize(item.menu_code));
    const recipeByName = byName.get(key);
    if (recipeByCode === null || (!recipeByCode && recipeByName === null) ||
        (recipeByCode && recipeByName && recipeByCode.id !== recipeByName.id)) return { ambiguous: true };
    const recipe = recipeByCode || recipeByName;
    const material = materialsByName.get(key);
    return !recipe && material === null ? { ambiguous: true } : { recipe, material };
  };
}

export async function esbDatasetHash(branchId, sales) {
  const ordered = sales.map(item => JSON.stringify([
    item.salesDate, item.menu_code, item.menu_name, item.qty, item.total, sourceCategory(item)
  ])).sort();
  const bytes = new TextEncoder().encode(JSON.stringify([branchId, ordered]));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return 'esb-v2-' + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

const isIsoDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value)
  && new Date(value + 'T00:00:00Z').toJSON()?.startsWith(value);

export function normalizeESBSales(rows, fallbackDate) {
  return rows.map(item => {
    const salesDate = String(item.salesDate || fallbackDate || '').slice(0, 10);
    const qty = Number(item.qty);
    const total = Number(item.total);
    if (!isIsoDay(salesDate) || !Number.isFinite(qty) || qty < 0 || !Number.isFinite(total)) {
      throw new Error(`Tanggal, kuantitas, atau subtotal tidak valid untuk ${item.menu_name || 'baris ESB'}.`);
    }
    return {
      salesDate,
      menu_name: String(item.menu_name || '').trim(),
      menu_code: String(item.menu_code || '').trim(),
      qty,
      total,
      category: String(item.category || 'ALL'),
      source_category: String(sourceCategory(item) ?? 'ALL').trim()
    };
  }).filter(item => item.menu_name);
}

function accumulateExpected(rows, key, material, item, qty, cost, counted) {
  const entry = rows.get(key) || {
    material_id: material.id, sales_date: item.salesDate, stock_unit: material.unit,
    expected_qty: 0, expected_cost_value: 0, total_sold: 0
  };
  entry.expected_qty += qty;
  entry.expected_cost_value += cost;
  if (!counted.has(String(material.id))) entry.total_sold += item.qty;
  counted.add(String(material.id));
  rows.set(key, entry);
}

function projectIngredient(ingredient, soldQty, unitConversionMap) {
  const material = ingredient.materials;
  const recipeQty = Number(ingredient.qty_in_use);
  if (!material || material.is_active === false || !ingredient.material_id || !Number.isFinite(recipeQty) || recipeQty < 0) {
    return { reason: 'bahan atau jumlah resep tidak valid.' };
  }
  const unit = ingredient.unit || material.unit;
  const consumed = recipeQty * soldQty;
  const normalized = convertQtyToStockUnit(material, consumed, unit, unitConversionMap);
  const priced = calculateIngredientCostResult(material, consumed, unit, unitConversionMap);
  if (!normalized.resolved || !material.unit || !priced.resolved) {
    return { material, reason: normalized.reason || priced.reason || 'satuan stok belum diisi.' };
  }
  return { material, qty: normalized.qty, cost: priced.amount };
}

function getSaleIngredients(recipe, material, decision) {
  const recipeIngredients = recipe?.recipe_ingredients || [];
  if (recipe && (recipeIngredients.length || !material || decision?.type === 'map')) return recipeIngredients;
  return [{ materials: material, material_id: material.id, qty_in_use: 1, unit: material.unit }];
}

export function buildESBProjections(sales, recipes, materials, decisions = {}, unitConversionMap) {
  const lookup = esbTargetLookup(recipes, materials);
  const salesByDate = new Map();
  const expectedByDay = new Map();
  const unmappedItems = new Set();
  const dataIssues = new Set();

  for (const item of sales) {
    salesByDate.set(item.salesDate, (salesByDate.get(item.salesDate) || 0) + item.total);
    if (item.qty <= 0) continue;
    const decision = decisions[esbMenuKey(item)];
    if (decision?.type === 'ignore' || decision?.type === 'new') continue;
    const { recipe, material, ambiguous } = lookup(item, decision);

    if (!recipe && !material) {
      unmappedItems.add(item.menu_name);
      if (ambiguous) dataIssues.add(`${item.menu_name}: kode atau nama cocok ke beberapa target. Pilih satu target.`);
      continue;
    }
    const ingredients = getSaleIngredients(recipe, material, decision);
    if (!ingredients.length) dataIssues.add(`${item.menu_name}: resep belum memiliki bahan.`);

    const counted = new Set();
    for (const ingredient of ingredients) {
      const projection = projectIngredient(ingredient, item.qty, unitConversionMap);
      if (projection.reason) {
        const material = projection.material ? ` → ${projection.material.name}` : '';
        dataIssues.add(`${item.menu_name}${material}: ${projection.reason}`);
        continue;
      }
      const { material, qty, cost } = projection;
      if (qty > 0) accumulateExpected(expectedByDay, `${item.salesDate}:${material.id}`, material, item, qty, cost, counted);
    }
  }

  return {
    salesByDate: Array.from(salesByDate, ([sales_date, amount]) => ({ sales_date, amount })),
    expectedByDay: Array.from(expectedByDay.values()),
    unmappedItems: Array.from(unmappedItems),
    dataIssues: Array.from(dataIssues)
  };
}
