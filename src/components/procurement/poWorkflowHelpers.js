import { poReceivedLabel } from '../../services/costUtils';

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
  return Boolean(roles.isHeadBar || roles.isBar);
}

// McCabe-safe strict PO stage-action resolver (V(G) <= 10)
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
    canCancel: (isPurch || isReceiver) && PROCESSABLE_WF_SET.has(wf)
  };
}

export function normalizeWaPhone(rawPhone) {
  const digits = String(rawPhone || '').replace(/[^0-9]/g, '');
  if (!digits) return '';
  return digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
}

function formatInquiryItemLine(it, i) {
  return `${i + 1}. ${it.item_name} - ${it.qty} ${it.unit || 'pck'}`;
}

function formatOrderItemLine(it, i) {
  const price = Number(it.unit_price || 0).toLocaleString('id-ID');
  return `${i + 1}. ${it.item_name} - ${it.qty} ${it.unit || 'pck'} (@ Rp ${price})`;
}

function computePoTotal(items, fallbackTotal) {
  const sum = items.reduce((acc, it) => acc + (Number(it.qty || 0) * Number(it.unit_price || 0)), 0);
  return sum > 0 ? sum : Number(fallbackTotal || 0);
}

export function buildSupplierWaUrl(supplierName, phone, po = {}, companyName = 'Tim Purchasing', mode = 'INQUIRY') {
  const waPhone = normalizeWaPhone(phone);
  const items = Array.isArray(po.items) ? po.items : [];
  const isOrder = mode === 'CONFIRM_ORDER';
  const lines = items.map(isOrder ? formatOrderItemLine : formatInquiryItemLine).join('\n');
  const totalStr = computePoTotal(items, po.total).toLocaleString('id-ID');
  const msg = isOrder
    ? `Halo *${supplierName}*,\nKami dari Purchasing *${companyName}* mengonfirmasi pemesanan Purchase Order:\n\n*No. PO:* ${po.invoice_no || '-'}\n*Area Kirim:* ${po.location || 'RESTO'}\n\n*Rincian Deal:*\n${lines}\n\n*Total Nilai PO:* Rp ${totalStr}\n\nMohon diproses sesuai kesepakatan dan sertakan Nota/Surat Jalan saat pengiriman. Terima kasih.`
    : `Halo *${supplierName}*,\nKami dari Purchasing *${companyName}* ingin menanyakan ketersediaan stok dan harga terbaru untuk kebutuhan berikut:\n\n*Ref. PO:* ${po.invoice_no || '-'}\n*Area Kirim:* ${po.location || 'RESTO'}\n\n*Daftar Bahan:*\n${lines}\n\nMohon info stok ready, harga per satuan terbaru, serta estimasi kirimnya. Terima kasih.`;
  const base = waPhone ? `https://wa.me/${waPhone}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(msg)}`;
}

export function findMaterialForPoItem(it, stock = []) {
  const targetId = String(it?.material_id ?? '');
  const targetName = String(it?.item_name ?? '').toLowerCase().trim();
  return stock.find(s => String(s.id) === targetId || String(s.name ?? '').toLowerCase().trim() === targetName) || null;
}

function estimateSupplierRefTotal(supName, items, stock) {
  const low = supName.toLowerCase();
  let sum = 0;
  let matchedCount = 0;
  for (const it of items) {
    const mat = findMaterialForPoItem(it, stock);
    const matSup = String(mat?.supplier ?? '').toLowerCase().trim();
    const refPrice = matSup === low ? Number(mat?.new_price || mat?.price || it.unit_price || 0) : Number(it.unit_price || 0);
    if (matSup === low) matchedCount += 1;
    sum += Number(it.qty || 0) * refPrice;
  }
  return { refTotal: sum, matchedCount };
}

function buildSupplierContactEntry(name, currentSupLower, suppliersList, items, stock) {
  const low = name.toLowerCase();
  const match = suppliersList.find(s => String(s.name ?? '').toLowerCase().trim() === low);
  const { refTotal, matchedCount } = estimateSupplierRefTotal(name, items, stock);
  return {
    name,
    phone: match ? (match.phone || match.contact || '') : '',
    isCurrent: currentSupLower === low,
    refTotal,
    matchedCount,
    isCheapest: false
  };
}

function markCheapestSupplier(entries) {
  if (entries.length <= 1) return entries;
  const positiveTotals = entries.map(e => e.refTotal).filter(v => v > 0);
  if (positiveTotals.length === 0) return entries;
  const minVal = Math.min(...positiveTotals);
  return entries.map(e => ({ ...e, isCheapest: e.refTotal === minVal }));
}

export function findSupportingSuppliersForPo(reviewPo, suppliersList = [], stock = []) {
  const names = new Set();
  const currentSup = String(reviewPo?.supplier ?? '').trim();
  if (currentSup) names.add(currentSup);
  const items = Array.isArray(reviewPo?.items) ? reviewPo.items : [];
  for (const it of items) {
    const mat = findMaterialForPoItem(it, stock);
    if (mat && mat.supplier) names.add(String(mat.supplier).trim());
  }
  const currentLow = currentSup.toLowerCase();
  const raw = [...names].filter(Boolean).map(n => buildSupplierContactEntry(n, currentLow, suppliersList, items, stock));
  return markCheapestSupplier(raw).sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent) || a.refTotal - b.refTotal);
}

export function evaluateDealPriceVariance(dealPrice, refPrice) {
  const deal = Number(dealPrice || 0);
  const ref = Number(refPrice || 0);
  if (ref <= 0 || deal <= 0) return { pct: 0, severity: 'NONE', label: '' };
  const pct = Math.round(((deal - ref) / ref) * 100);
  if (pct >= 10) return { pct, severity: 'HIGH', label: `Naik +${pct}% dari Rp ${ref.toLocaleString('id-ID')}` };
  if (pct <= -5) return { pct, severity: 'SAVING', label: `Hemat ${Math.abs(pct)}% dari Rp ${ref.toLocaleString('id-ID')}` };
  return { pct, severity: 'NORMAL', label: '' };
}

export function formatShortTimeWib(isoStr) {
  if (!isoStr) return '';
  try {
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

const rupiah = (value) => `Rp ${Number(value || 0).toLocaleString('id-ID')}`;

/** Kolom dan baris cetakan PO. Sesudah PO diperiksa, jumlah dipisah menjadi Dipesan dan Datang. */
export function buildPoPrintTable(items, canSeePoPrices, total) {
  const list = items || [];
  const checked = list.some((item) => item.ordered_qty != null);
  const columns = [
    { key: 'no', label: '#' },
    { key: 'item', label: 'Nama Item' },
    ...(checked ? [{ key: 'ordered', label: 'Dipesan' }, { key: 'qty', label: 'Datang' }] : [{ key: 'qty', label: 'Kuantiti' }]),
    ...(canSeePoPrices ? [{ key: 'price', label: 'Harga Satuan' }, { key: 'subtotal', label: 'Subtotal' }] : []),
  ];
  const rows = list.map((item, i) => ({
    no: i + 1,
    item: item.item_name || '-',
    ...(checked
      ? { ordered: `${item.ordered_qty ?? item.qty} ${item.unit || ''}`, qty: poReceivedLabel(item) }
      : { qty: `${item.qty} ${item.unit || ''}` }),
    ...(canSeePoPrices ? { price: rupiah(item.unit_price), subtotal: rupiah((item.qty || 0) * (item.unit_price || 0)) } : {}),
  }));
  if (canSeePoPrices) {
    rows.push({ no: '', item: 'TOTAL PEMBELIAN', ...(checked ? { ordered: '' } : {}), qty: '', price: '', subtotal: rupiah(total) });
  }
  return { columns, rows };
}

/** Satu barang untuk kolom rincian di ekspor Excel. */
export function poItemSummaryText(item, { showPrices = true } = {}) {
  const unit = item.unit || 'unit';
  const differs = item.ordered_qty != null && Number(item.ordered_qty) !== Number(item.qty);
  if (differs && Number(item.qty) === 0) return `${item.item_name} (tidak datang, dipesan ${item.ordered_qty} ${unit})`;
  const price = showPrices ? ` @ ${rupiah(item.unit_price)}` : '';
  return `${item.item_name} (${item.qty} ${unit}${price}${differs ? `, dipesan ${item.ordered_qty}` : ''})`;
}
