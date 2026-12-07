const TERMINAL_WF_SET = new Set(['COMPLETED', 'RECEIVED', 'CLOSED_REJECTED', 'CANCELLED', 'CANCELED']);
const TERMINAL_DB_SET = new Set(['RECEIVED', 'CANCELLED', 'CANCELED']);
const PROCESSABLE_WF_SET = new Set(['REQUESTED', 'DRAFT', 'ON_REVIEW', 'VALIDATION_SUPPLIER', 'PENDING_HEADBAR']);
const IN_ORDER_WF_SET = new Set(['IN_ORDER', 'APPROVED', 'SENT']);
const FINALIZABLE_WF_SET = new Set(['ACCEPTED', 'REJECTED']);

const NO_PO_ACTIONS = Object.freeze({
  canAccHeadBar: false,
  canProcessPo: false,
  canMarkArrived: false,
  canOpenCheckModal: false,
  canAcceptOrReject: false,
  canFinalizePo: false,
  canCancel: false
});

export const PO_STATUS_BADGE_META = {
  PENDING_HEADBAR: { label: 'Menunggu Head Bar', bg: '#f3e8ff', color: '#7e22ce', border: '#d8b4fe' },
  REQUESTED: { label: 'Requested', bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' },
  DRAFT: { label: 'Requested', bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' },
  ON_REVIEW: { label: 'On Review', bg: '#eff6ff', color: '#1d4ed8', border: '#bfdbfe' },
  VALIDATION_SUPPLIER: { label: 'Konfirmasi Supplier', bg: '#fef3c7', color: '#b45309', border: '#fde68a' },
  IN_ORDER: { label: 'In Order', bg: '#e0f2fe', color: '#0369a1', border: '#7dd3fc' },
  APPROVED: { label: 'In Order', bg: '#e0f2fe', color: '#0369a1', border: '#7dd3fc' },
  SENT: { label: 'In Order', bg: '#e0f2fe', color: '#0369a1', border: '#7dd3fc' },
  ON_CHECKED: { label: 'On Checked', bg: '#fef9c3', color: '#a16207', border: '#fde047' },
  ACCEPTED: { label: 'Accepted', bg: '#dcfce7', color: '#15803d', border: '#86efac' },
  REJECTED: { label: 'Rejected', bg: '#fee2e2', color: '#b91c1c', border: '#fca5a5' },
  COMPLETED: { label: 'Completed', bg: '#d1fae5', color: '#065f46', border: '#6ee7b7' },
  RECEIVED: { label: 'Completed', bg: '#d1fae5', color: '#065f46', border: '#6ee7b7' },
  CLOSED_REJECTED: { label: 'Selesai (Rejected)', bg: '#fecaca', color: '#991b1b', border: '#f87171' },
  CANCELED: { label: 'Canceled', bg: '#ffe4e6', color: '#be123c', border: '#fda4af' },
  CANCELLED: { label: 'Canceled', bg: '#ffe4e6', color: '#be123c', border: '#fda4af' }
};

export function pickPoWorkflowCode(inv) {
  if (!inv) return 'REQUESTED';
  if (inv.workflow_status) return String(inv.workflow_status).toUpperCase();
  if (inv.approval_status) return String(inv.approval_status).toUpperCase();
  if (inv.status) return String(inv.status).toUpperCase();
  return 'REQUESTED';
}

function getPoFieldUpper(inv, field, fallback) {
  if (!inv || !inv[field]) return fallback;
  return String(inv[field]).toUpperCase();
}

function isAreaReceiverRole(loc, roles) {
  if (loc === 'CENTRAL') return Boolean(roles.isCentral);
  return Boolean(roles.isHeadBar);
}

// McCabe-safe strict PO stage-action resolver (V(G) <= 9)
export function resolvePoRowActions(inv, roles = {}) {
  const wf = pickPoWorkflowCode(inv);
  const isPurch = Boolean(roles.isPurchasing);
  if (FINALIZABLE_WF_SET.has(wf)) {
    return { ...NO_PO_ACTIONS, canFinalizePo: isPurch };
  }
  const dbStatus = getPoFieldUpper(inv, 'status', 'DRAFT');
  if (TERMINAL_WF_SET.has(wf) || TERMINAL_DB_SET.has(dbStatus)) {
    return NO_PO_ACTIONS;
  }
  const isReceiver = isAreaReceiverRole(getPoFieldUpper(inv, 'location', 'RESTO'), roles);
  const isOnChecked = wf === 'ON_CHECKED';
  return {
    canAccHeadBar: Boolean(roles.isHeadBar) && wf === 'PENDING_HEADBAR',
    canProcessPo: isPurch && PROCESSABLE_WF_SET.has(wf),
    canMarkArrived: isReceiver && IN_ORDER_WF_SET.has(wf),
    canOpenCheckModal: isReceiver && isOnChecked,
    canAcceptOrReject: isReceiver && isOnChecked,
    canFinalizePo: false,
    canCancel: isPurch && !isOnChecked
  };
}

export function normalizeWaPhone(rawPhone) {
  const digits = String(rawPhone || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  return digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
}

function formatPoItemLine(it, i) {
  const price = Number(it.unit_price || 0).toLocaleString('id-ID');
  return `${i + 1}. ${it.item_name} - ${it.qty} ${it.unit || 'pck'} (@ Rp ${price})`;
}

function computePoTotal(items, fallbackTotal) {
  const sum = items.reduce((acc, it) => acc + (Number(it.qty || 0) * Number(it.unit_price || 0)), 0);
  return sum > 0 ? sum : Number(fallbackTotal || 0);
}

export function buildSupplierWaUrl(supplierName, phone, po = {}, companyName = 'Tim Purchasing') {
  const waPhone = normalizeWaPhone(phone);
  const items = Array.isArray(po.items) ? po.items : [];
  const lines = items.map(formatPoItemLine).join('\n');
  const totalStr = computePoTotal(items, po.total).toLocaleString('id-ID');
  const msg = `Halo *${supplierName}*,\nKami dari Purchasing *${companyName}* ingin menanyakan ketersediaan dan konfirmasi harga untuk Purchase Order:\n\n*No. PO:* ${po.invoice_no || '-'}\n*Area Kirim:* ${po.location || 'RESTO'}\n\n*Daftar Item:*\n${lines}\n\n*Estimasi Total:* Rp ${totalStr}\n\nMohon info ketersediaan stok, harga terbaru, dan jadwal pengiriman. Terima kasih.`;
  const base = waPhone ? `https://wa.me/${waPhone}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(msg)}`;
}

function findMaterialForPoItem(it, stock) {
  const targetId = String(it.material_id ?? '');
  const targetName = String(it.item_name ?? '').toLowerCase();
  return stock.find(s => String(s.id) === targetId || String(s.name ?? '').toLowerCase() === targetName);
}

function buildSupplierContactEntry(name, currentSupLower, suppliersList) {
  const low = name.toLowerCase();
  const match = suppliersList.find(s => String(s.name ?? '').toLowerCase().trim() === low);
  return {
    name,
    phone: match ? (match.phone || match.contact || '') : '',
    isCurrent: currentSupLower === low
  };
}

export function findSupportingSuppliersForPo(reviewPo, suppliersList = [], stock = []) {
  const names = new Set();
  const currentSup = String(reviewPo?.supplier ?? '').trim();
  if (currentSup) names.add(currentSup);
  for (const it of (reviewPo?.items ?? [])) {
    const mat = findMaterialForPoItem(it, stock);
    if (mat && mat.supplier) names.add(String(mat.supplier).trim());
  }
  const currentLow = currentSup.toLowerCase();
  return [...names].filter(Boolean).map(n => buildSupplierContactEntry(n, currentLow, suppliersList));
}
