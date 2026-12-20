const RECEIVED_WORKFLOWS = ['ACCEPTED', 'COMPLETED'];
const SENT_WORKFLOWS = ['IN_ORDER', 'APPROVED', 'SENT', 'ON_CHECKED', 'ACCEPTED', 'REJECTED', 'CLOSED_REJECTED'];
const CLOSED_WORKFLOWS = new Set(['ACCEPTED','COMPLETED','CLOSED_REJECTED','CANCELED','CANCELLED','RECEIVED']);
const CANCELLED_WORKFLOWS = ['REJECTED', 'CLOSED_REJECTED', 'CANCELED'];
const REJECTION_FILTER_VALUES = '(CLOSED_REJECTED,REJECTED,CANCELED,CANCELLED)';

export function normalizePoWorkflow(inv, legacyWorkflow) {
  const status = String(inv?.status || 'DRAFT').toUpperCase();
  const workflow = String(inv?.workflow_status || inv?.approval_status || legacyWorkflow || status).toUpperCase();

  if (workflow === 'CLOSED_REJECTED') return workflow;
  if (status === 'RECEIVED' || status === 'GOODS_RECEIVED') {
    return RECEIVED_WORKFLOWS.includes(workflow) ? workflow : 'COMPLETED';
  }
  if (status === 'SENT' && !SENT_WORKFLOWS.includes(workflow)) return 'IN_ORDER';
  if (status === 'CANCELLED' && !CANCELLED_WORKFLOWS.includes(workflow)) return 'CANCELLED';
  return workflow;
}

const SPEND_EXCLUDED_WORKFLOWS = new Set(['REJECTED', 'CLOSED_REJECTED', 'CANCELED', 'CANCELLED']);

// Keputusan Owner 20 Des 2026: untuk PO, workflow_status (CLOSED_REJECTED) adalah satu-satunya
// acuan "ditolak". Kolom status PO yang ditolak tetap SENT, jadi jangan dibaca sendirian.
export function isPoRejected(inv) {
  const wf = normalizePoWorkflow(inv);
  return wf === 'REJECTED' || wf === 'CLOSED_REJECTED';
}

// PO ditolak atau dibatalkan tidak pernah memposting stok, jadi tidak boleh masuk total belanja/PO aktif.
export function isPoSpendCountable(inv) {
  return !SPEND_EXCLUDED_WORKFLOWS.has(normalizePoWorkflow(inv));
}

export function isPoAwaitingWork(inv) {
  return ['DRAFT','SENT'].includes(inv.status) && !CLOSED_WORKFLOWS.has(normalizePoWorkflow(inv));
}

// The same filter drives both the invoice list and export.
export function applyPoStatusFilter(query, status) {
  switch (status) {
    case 'SENT':
      return query.eq('status', 'SENT')
        .or(`workflow_status.not.in.${REJECTION_FILTER_VALUES},and(workflow_status.is.null,or(approval_status.is.null,approval_status.not.in.${REJECTION_FILTER_VALUES}))`);
    case 'CANCELLED':
      return query.or(`status.eq.CANCELLED,workflow_status.in.${REJECTION_FILTER_VALUES},and(workflow_status.is.null,approval_status.in.${REJECTION_FILTER_VALUES})`);
    case 'RECEIVED':
      return query.eq('status', status);
    case 'DRAFT':
    case 'REQUESTED':
    case 'PENDING_APPROVAL':
    case 'APPROVED':
    case 'REJECTED':
      return query.eq('status', 'DRAFT');
    default:
      return query;
  }
}
