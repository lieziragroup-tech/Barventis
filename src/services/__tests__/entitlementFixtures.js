// Fixture bentuk get_my_entitlements_v1 untuk tes TP-4 (bukan berkas tes; tidak dijalankan sendiri).
// Bentuk mengikuti migrasi 20261227000000: Owner mendapat usage, period_end, days_left, over_limit; peran lain tidak.
export const NOW = new Date('2026-12-29T05:00:00Z'); // 29 Des 2026 12:00 WIB

const UMKM_LIMITS = {
  max_branches: 1, max_active_users: 3, max_recipes: 100, max_materials: 300,
  max_pos_orders_per_day: 150, pos_soft_buffer_pct: 10,
};
const RESTO_LIMITS = {
  max_branches: 3, max_active_users: 15, max_recipes: 500, max_materials: 1500,
  max_pos_orders_per_day: 1500, pos_soft_buffer_pct: 10,
};
const NO_LIMITS = {
  max_branches: null, max_active_users: null, max_recipes: null, max_materials: null,
  max_pos_orders_per_day: null, pos_soft_buffer_pct: 10,
};
const USAGE = { branches: 1, users: 2, recipes: 40, materials: 120, pos_orders_today: 30 };

const base = {
  has_subscription: true, stored_state: 'ACTIVE', state: 'ACTIVE', enforcement_enabled: true,
  period_end: '2027-01-29', trial_ends_at: null, grace_days: 7, days_left: 31, usage: USAGE, over_limit: [],
};

export const umkm = (over = {}) => ({
  ...base, plan_code: 'UMKM', plan_name: 'UMKM', limits: { ...UMKM_LIMITS },
  features: { central_ibt: false, po_flow: false }, ...over,
});
export const resto = (over = {}) => ({
  ...base, plan_code: 'RESTO', plan_name: 'Resto', limits: { ...RESTO_LIMITS },
  features: { central_ibt: true, po_flow: true }, ...over,
});
// Tenant lama yang di-grandfather TP-1: CUSTOM, aktif, tanpa batas, tanpa akhir periode.
export const customGrandfathered = (over = {}) => ({
  ...base, plan_code: 'CUSTOM', plan_name: 'Custom', limits: { ...NO_LIMITS },
  features: { central_ibt: true, po_flow: true }, period_end: null, days_left: null, ...over,
});
export const withUsage = (ent, usage) => ({ ...ent, usage: { ...ent.usage, ...usage } });
// Peran non-Owner: server tidak mengirim usage, period_end, days_left, over_limit.
export const forNonOwner = (ent) => {
  const { usage, period_end, trial_ends_at, grace_days, days_left, over_limit, ...rest } = ent; // eslint-disable-line no-unused-vars
  return rest;
};
