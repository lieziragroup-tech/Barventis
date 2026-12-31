import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';

// TP-2: pembungkus api.js untuk RPC langganan. Nama parameter harus persis sama dengan tanda tangan fungsi SQL
// (PostgREST memetakan lewat nama), jadi dicocokkan langsung dengan teks migrasi.
const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock('../../lib/supabase', () => ({ supabase: { from, rpc }, isAdminRole: () => false }));

const here = dirname(fileURLToPath(import.meta.url));
const migration = readFileSync(resolve(here, '../../../supabase/migrations/20261227000100_plans_superadmin_rpcs.sql'), 'utf8');

const sqlParams = (fn) => {
  const head = migration.slice(migration.indexOf(`CREATE OR REPLACE FUNCTION public.${fn}(`));
  const list = head.slice(head.indexOf('(') + 1, head.indexOf(')'));
  return list.split(',').map((p) => p.trim().split(/\s+/)[0]);
};

beforeEach(() => {
  from.mockReset();
  rpc.mockReset();
  rpc.mockResolvedValue({ data: { ok: true }, error: null });
});

const CALLS = [
  ['set_tenant_plan_v1', () => api.setTenantPlan({ tenantId: 't', plan: 'RESTO', state: 'ACTIVE', trialEndsAt: null, periodEnd: '2027-01-15', note: 'n' })],
  ['record_subscription_payment_v1', () => api.recordSubscriptionPayment({ tenantId: 't', amount: 199000, paidAt: '2026-12-28', months: 1, method: 'TRANSFER', reference: 'r' })],
  ['void_subscription_payment_v1', () => api.voidSubscriptionPayment('p', 'salah nominal')],
  ['set_limit_overrides_v1', () => api.setLimitOverrides('t', { max_branches: 2 })],
  ['set_plan_setting_v1', () => api.setEnforcementEnabled(true)],
];

describe('nama parameter RPC sama dengan tanda tangan SQL', () => {
  it.each(CALLS)('%s', async (fn, call) => {
    await call();
    expect(rpc).toHaveBeenCalledTimes(1);
    const [name, params] = rpc.mock.calls[0];
    expect(name).toBe(fn);
    expect(Object.keys(params).sort()).toEqual(sqlParams(fn).sort());
  });

  it('setEnforcementEnabled mengirim kunci enforcement_enabled dan nilai boolean sungguhan', async () => {
    await api.setEnforcementEnabled(0);
    expect(rpc).toHaveBeenCalledWith('set_plan_setting_v1', { p_key: 'enforcement_enabled', p_value: false });
    await api.setEnforcementEnabled('ya');
    expect(rpc).toHaveBeenLastCalledWith('set_plan_setting_v1', { p_key: 'enforcement_enabled', p_value: true });
  });
});

describe('penanganan galat', () => {
  it('awalan "AUTH: " dibuang dari pesan server', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'AUTH: Hanya Super Admin yang dapat mengelola langganan.' } });
    await expect(api.voidSubscriptionPayment('p', 'x')).rejects.toThrow(/^Hanya Super Admin yang dapat mengelola langganan\.$/);
  });

  it('fungsi belum ada di database (migrasi belum diterapkan) memberi pesan SYSTEM_UPDATE_REQUIRED yang jelas', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.set_tenant_plan_v1' } });
    await expect(api.setTenantPlan({ tenantId: 't', plan: 'UMKM', state: 'TRIAL' })).rejects.toThrow(/SYSTEM_UPDATE_REQUIRED/);
  });

  it('galat lain diteruskan apa adanya, hasil sukses dikembalikan utuh', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: '23505', message: 'Pembayaran identik baru saja dicatat.' } });
    await expect(api.recordSubscriptionPayment({ tenantId: 't', amount: 1, paidAt: '2026-12-28', months: 1, method: 'CASH' })).rejects.toThrow('Pembayaran identik baru saja dicatat.');
    rpc.mockResolvedValueOnce({ data: { payment_id: 'p1', period_end: '2027-01-15' }, error: null });
    await expect(api.recordSubscriptionPayment({ tenantId: 't', amount: 1, paidAt: '2026-12-28', months: 1, method: 'CASH' })).resolves.toEqual({ payment_id: 'p1', period_end: '2027-01-15' });
  });
});

describe('pembacaan (SELECT lewat RLS Superadmin)', () => {
  const builder = (result) => {
    const c = { select: vi.fn(() => c), order: vi.fn(() => c), eq: vi.fn(() => c), then: (res, rej) => Promise.resolve(result).then(res, rej) };
    return c;
  };

  it('katalog diurutkan sort_order, pembayaran diambil per tenant dari yang terbaru', async () => {
    const cat = builder({ data: [{ code: 'UMKM' }], error: null });
    from.mockReturnValueOnce(cat);
    await expect(api.getPlanCatalog()).resolves.toEqual([{ code: 'UMKM' }]);
    expect(from).toHaveBeenCalledWith('subscription_plans');
    expect(cat.order).toHaveBeenCalledWith('sort_order', { ascending: true });

    const pay = builder({ data: [], error: null });
    from.mockReturnValueOnce(pay);
    await api.getSubscriptionPayments('t-1');
    expect(from).toHaveBeenLastCalledWith('subscription_payments');
    expect(pay.eq).toHaveBeenCalledWith('tenant_id', 't-1');
    expect(pay.order).toHaveBeenCalledWith('created_at', { ascending: false });
  });

  it('riwayat saklar: tabel plan_setting_changes, terbaru dulu, dibatasi 5 secara bawaan, galat dibungkus', async () => {
    const c = { select: vi.fn(() => c), order: vi.fn(() => c), limit: vi.fn(() => c), then: (res, rej) => Promise.resolve({ data: [{ id: 'c1' }], error: null }).then(res, rej) };
    from.mockReturnValueOnce(c);
    await expect(api.getPlanSettingChanges()).resolves.toEqual([{ id: 'c1' }]);
    expect(from).toHaveBeenLastCalledWith('plan_setting_changes');
    expect(c.select).toHaveBeenCalledWith('id,key,old_value,new_value,changed_by,changed_at');
    expect(c.order).toHaveBeenCalledWith('changed_at', { ascending: false });
    expect(c.limit).toHaveBeenCalledWith(5);

    const c2 = { select: vi.fn(() => c2), order: vi.fn(() => c2), limit: vi.fn(() => c2), then: (res, rej) => Promise.resolve({ data: null, error: { message: 'relation does not exist' } }).then(res, rej) };
    from.mockReturnValueOnce(c2);
    await expect(api.getPlanSettingChanges(20)).rejects.toThrow('Gagal memuat riwayat saklar: relation does not exist');
    expect(c2.limit).toHaveBeenCalledWith(20);
  });

  it('galat baca dibungkus dengan pesan berbahasa Indonesia dan data kosong menjadi []', async () => {
    from.mockReturnValueOnce(builder({ data: null, error: { message: 'permission denied' } }));
    await expect(api.getTenantSubscriptions()).rejects.toThrow('Gagal memuat langganan tenant: permission denied');
    from.mockReturnValueOnce(builder({ data: null, error: null }));
    await expect(api.getPlanSettings()).resolves.toEqual([]);
  });
});
