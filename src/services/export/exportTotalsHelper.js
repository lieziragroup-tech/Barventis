const EXCLUDED_KEY_RX = /^(no|#|id|sku|kode|code|tanggal|date|waktu|time|periode|period|hp|phone|telp|wa|status|rasio|ratio|margin|persen|percent|%|konversi|conversion)$/i;
const EXCLUDED_SUBSTR_RX = /(tanggal|date|waktu|kode|sku|phone|telp|rasio|ratio|margin|%|persen|percent|harga\s*(satuan|\/\s*(pack|unit|pcs|kg|btl|pck)|beli\s*\/\s*unit|bon|nota)|unit_price|price_per|minimum\s*stok|min_stock)/i;
const CURRENCY_HINT_RX = /(rp|idr|harga|price|total|subtotal|nilai|value|biaya|cost|hpp|cogs|omzet|revenue|sales|penjualan|belanja|pengeluaran|expense|laba|profit|nominal|selisih|variance|amount|petty|tempo)/i;
const EXISTING_TOTAL_RX = /^(total|grand total|jumlah total|subtotal keseluruhan)/i;

function parseIdrString(trimmed) {
  const neg = trimmed.includes('-');
  const num = parseFloat(trimmed.replace(/[^0-9,]/g, '').replace(',', '.'));
  if (!Number.isFinite(num)) return null;
  return neg ? -Math.abs(num) : num;
}

function parsePlainNumberString(trimmed) {
  if (!/^-?[\d.,]+$/.test(trimmed)) return null;
  const hasMultiDots = (trimmed.match(/\./g) || []).length > 1;
  const normalized = hasMultiDots ? trimmed.replace(/\./g, '').replace(',', '.') : trimmed.replace(',', '.');
  const num = parseFloat(normalized);
  return Number.isFinite(num) ? num : null;
}

export function parseAccountingNumber(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed || trimmed === '-' || trimmed === '—' || trimmed.includes('%')) return null;
  if (/^-?\s*Rp\.?\s*|^Rp\.?\s*-/i.test(trimmed)) return parseIdrString(trimmed);
  return parsePlainNumberString(trimmed);
}

export function isRowAlreadyTotal(rowObj, keys) {
  if (!rowObj || typeof rowObj !== 'object') return false;
  for (const k of keys.slice(0, 3)) {
    const text = String(rowObj[k] ?? '').trim();
    if (EXISTING_TOTAL_RX.test(text)) return true;
  }
  return false;
}

function isColumnExcluded(colKey, colLabel) {
  const k = String(colKey || '').trim();
  const l = String(colLabel || '').trim();
  if (/^(price|unit_price|harga)$/i.test(k) && !/(total|nilai|subtotal)/i.test(l)) return true;
  return EXCLUDED_KEY_RX.test(k) || EXCLUDED_KEY_RX.test(l) || EXCLUDED_SUBSTR_RX.test(l) || EXCLUDED_SUBSTR_RX.test(k);
}

function detectColumnCurrency(colKey, colLabel, rows) {
  if (CURRENCY_HINT_RX.test(String(colKey || '')) || CURRENCY_HINT_RX.test(String(colLabel || ''))) {
    return true;
  }
  return rows.some(r => typeof r?.[colKey] === 'string' && /Rp\.?\s*/i.test(r[colKey]));
}

export function formatExportNumber(num, isCurrency) {
  const safe = Number.isFinite(num) ? num : 0;
  if (isCurrency) {
    const absStr = Math.round(Math.abs(safe)).toLocaleString('id-ID');
    return safe < 0 ? `-Rp ${absStr}` : `Rp ${absStr}`;
  }
  const rounded = Math.round(safe * 100) / 100;
  return rounded.toLocaleString('id-ID');
}

function analyzeSingleColumn(col, dataRows) {
  if (isColumnExcluded(col.key, col.label)) return null;
  let validCount = 0;
  let sum = 0;
  for (const r of dataRows) {
    const parsed = parseAccountingNumber(r?.[col.key]);
    if (parsed !== null) {
      validCount += 1;
      sum += parsed;
    }
  }
  if (validCount === 0) return null;
  const isCurrency = detectColumnCurrency(col.key, col.label, dataRows);
  return {
    key: col.key,
    label: col.label,
    sum: Math.round(sum * 100) / 100,
    isCurrency,
    formatted: formatExportNumber(sum, isCurrency)
  };
}

export function computeExportColumnTotals(columns, rows) {
  const safeCols = Array.isArray(columns) ? columns : [];
  const safeRows = Array.isArray(rows) ? rows : [];
  const keys = safeCols.map(c => c.key);
  const dataRows = safeRows.filter(r => !isRowAlreadyTotal(r, keys));
  const hasExistingTotalRow = dataRows.length < safeRows.length;

  const totalsByKey = {};
  const summaryItems = [];

  for (const col of safeCols) {
    const stat = analyzeSingleColumn(col, dataRows);
    if (stat) {
      totalsByKey[col.key] = stat;
      summaryItems.push(stat);
    }
  }

  return {
    dataRows,
    hasExistingTotalRow,
    totalsByKey,
    summaryItems,
    hasAnyTotals: summaryItems.length > 0
  };
}

export function normalizeColumnsFromRows(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const keySet = new Set();
  for (const r of rows) {
    if (r && typeof r === 'object') {
      Object.keys(r).forEach(k => keySet.add(k));
    }
  }
  return [...keySet].map(k => ({ key: k, label: k }));
}
