// Ringkasan keuangan Owner untuk satu cabang (client-side). Aturan harus sama dengan
// get_owner_dashboard_finance_v19 di Supabase supaya angka "satu cabang" dan "Semua Cabang" cocok.
export const OWNER_WASTE_TYPES = new Set(['WASTE', 'BREAKAGE', 'EXPIRED']);

// Mutasi Central -> cabang memindahkan persediaan; OUT-nya bukan biaya pemakaian (retest F-3).
export const INTER_BRANCH_DISPATCH_MODULE = 'inter_branch_dispatch';

export function isInterBranchDispatchOut(tx) {
  return String(tx?.type ?? '').toUpperCase() === 'OUT' && tx?.source_module === INTER_BRANCH_DISPATCH_MODULE;
}

export function summarizeOwnerPeriodMetrics(transactions = [], period = '') {
  const totals = { OUT: 0, PURCHASE_IN: 0, WASTE: 0 };
  for (const tx of transactions) {
    if (!String(tx?.date ?? '').startsWith(period)) continue;
    if (isInterBranchDispatchOut(tx)) continue;
    const amt = Math.abs(Number(tx?.amount) || 0);
    const key = String(tx?.type ?? '').toUpperCase();
    if (key === 'OUT' || key === 'PURCHASE_IN') totals[key] += amt;
    else if (OWNER_WASTE_TYPES.has(key)) totals.WASTE += amt;
  }
  return { actualExpense: totals.OUT > 0 ? totals.OUT : totals.PURCHASE_IN, wasteLoss: totals.WASTE };
}
