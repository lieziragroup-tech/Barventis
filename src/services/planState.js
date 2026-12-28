// Tampilan status langganan untuk panel Superadmin (TP-2). HANYA untuk tampilan: sumber kebenaran status efektif
// adalah fungsi SQL bv2_tenant_effective_state; fungsi ini meniru aturannya dan dijaga tes paritas batas hari.
// Tanggal dihitung dalam WIB (UTC+7) seperti di server.
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const wibDateString = (now = new Date()) => new Date(now.getTime() + WIB_OFFSET_MS).toISOString().slice(0, 10);

const dayNumber = (dateStr) => Math.floor(Date.parse(`${dateStr}T00:00:00Z`) / DAY_MS);

export const addDays = (dateStr, n) => new Date((dayNumber(dateStr) + n) * DAY_MS).toISOString().slice(0, 10);

export const daysBetween = (fromDateStr, toDateStr) => dayNumber(toDateStr) - dayNumber(fromDateStr);

// sub: baris tenant_subscriptions (atau null bila tenant belum punya langganan); tenantStatus: tenants.status.
export function effectiveSubscriptionState(sub, tenantStatus, now = new Date()) {
  if (tenantStatus !== 'active') return 'SUSPENDED';
  if (!sub) return 'ACTIVE';
  if (sub.state === 'TRIAL') {
    return now.getTime() <= Date.parse(sub.trial_ends_at) ? 'TRIAL' : 'SUSPENDED';
  }
  const today = wibDateString(now);
  if (!sub.period_end || today <= sub.period_end) return 'ACTIVE';
  if (today <= addDays(sub.period_end, sub.grace_days ?? 7)) return 'GRACE';
  return 'SUSPENDED';
}

export const SUBSCRIPTION_STATE_LABEL = {
  TRIAL: 'Uji coba',
  ACTIVE: 'Aktif',
  GRACE: 'Masa tenggang',
  SUSPENDED: 'Ditangguhkan',
};

// Sisa hari menuju batas yang relevan (akhir uji coba atau akhir periode); null bila tanpa batas waktu.
export function subscriptionDaysLeft(sub, now = new Date()) {
  if (!sub) return null;
  const today = wibDateString(now);
  if (sub.state === 'TRIAL' && sub.trial_ends_at) return daysBetween(today, wibDateString(new Date(sub.trial_ends_at)));
  if (sub.period_end) return daysBetween(today, sub.period_end);
  return null;
}

export const PAYMENT_METHODS = [
  { value: 'TRANSFER', label: 'Transfer bank' },
  { value: 'QRIS', label: 'QRIS' },
  { value: 'CASH', label: 'Tunai' },
  { value: 'OTHER', label: 'Lainnya' },
];

export const formatRupiah = (n) => `Rp${Number(n || 0).toLocaleString('id-ID')}`;

export const planPriceLabel = (plan) => (plan.price_idr == null ? 'sesuai kontrak' : `${formatRupiah(plan.price_idr)} / bulan`);
