export function buildPendingCentralMap(transferRequests = []) {
  const map = {};
  for (const tx of (transferRequests || [])) {
    if (!tx || !tx.material_id) continue;
    const notes = String(tx.notes || '').toLowerCase();
    const isFromCentral = notes.includes('central') && !notes.includes('➔ central');
    if (!isFromCentral) continue;
    const key = String(tx.material_id);
    map[key] = (map[key] || 0) + Math.max(0, Number(tx.qty || 0));
  }
  return map;
}

function round2(n) {
  return Math.round(Number(n || 0) * 100) / 100;
}

function findStockForItem(it, stock) {
  const idStr = String(it?.material_id ?? '');
  const nameLow = String(it?.item_name ?? '').toLowerCase().trim();
  return (stock || []).find(
    s => String(s.id) === idStr || String(s.name ?? '').toLowerCase().trim() === nameLow
  ) || null;
}

function classifySingleItem(it, stock, pendingMap) {
  const mat = findStockForItem(it, stock);
  const reqQty = Math.max(0, Number(it?.qty || 0));
  const physicalCentral = Math.max(0, Number(mat?.qty_central || 0));
  const pendingOut = Math.max(0, Number(pendingMap[String(it?.material_id ?? '')] || 0));
  const availableCentral = round2(Math.max(0, physicalCentral - pendingOut));

  let coverage = 'NO_CENTRAL';
  let fromCentral = 0;
  let toPo = reqQty;

  if (availableCentral >= reqQty && reqQty > 0) {
    coverage = 'FULL_CENTRAL';
    fromCentral = reqQty;
    toPo = 0;
  } else if (availableCentral > 0 && reqQty > 0) {
    coverage = 'PARTIAL_CENTRAL';
    fromCentral = availableCentral;
    toPo = round2(reqQty - availableCentral);
  }

  return {
    ...it,
    physicalCentral,
    pendingOut,
    availableCentral,
    fromCentral,
    toPo,
    coverage
  };
}

export function analyzePoItemsAgainstCentral(items = [], stock = [], pendingCentralMap = {}) {
  const rows = (items || []).map(it => classifySingleItem(it, stock, pendingCentralMap));
  const transferItems = rows.filter(r => r.fromCentral > 0);
  const remainingPoItems = rows.filter(r => r.toPo > 0).map(r => ({
    ...r,
    qty: r.toPo
  }));

  return {
    rows,
    transferItems,
    remainingPoItems,
    hasCentralCoverage: transferItems.length > 0,
    allCoveredByCentral: transferItems.length > 0 && remainingPoItems.length === 0
  };
}
