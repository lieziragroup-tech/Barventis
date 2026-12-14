const CENTRAL_VARIANTS_RX = /^(central|central\s*warehouse|gudang\s*central|central\s*warehouse\s*\(.*\))$/i;
const RESTO_VARIANTS_RX = /^(resto|resto\s*\/\s*bar|bar\s*\/\s*resto|resto\s*cabang|resto\s*bar|bar\s*resto|resto\s*\(.*\))$/i;

export function formatLocationDisplay(rawValue, activeBranchName = '') {
  const clean = String(rawValue || '').trim();
  const branchFallback = String(activeBranchName || '').replace(/^cabang\s+/i, '').trim() || 'Resto';
  if (!clean) return branchFallback;
  if (CENTRAL_VARIANTS_RX.test(clean)) return 'Central';
  if (RESTO_VARIANTS_RX.test(clean)) return branchFallback;
  return clean.replace(/^cabang\s+/i, '').trim() || branchFallback;
}
