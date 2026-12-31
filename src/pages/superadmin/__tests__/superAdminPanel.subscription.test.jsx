// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import SuperAdminPanel from '../SuperAdminPanel';
import ConfirmDialogHost from '../../../components/shared/ConfirmDialogHost';

// TP-2 / FR-P6: panel langganan Superadmin. Kriteria 5: tidak ada kolom teks bebas untuk paket maupun batas;
// paket hanya dipilih dari katalog, batas hanya lewat kolom angka pada paket CUSTOM, semua penulisan lewat RPC (api.*).
const h = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  inserts: [],
  updates: [],
  api: {
    getPlanCatalog: vi.fn(),
    getTenantSubscriptions: vi.fn(),
    getPlanSettings: vi.fn(),
    getPlanSettingChanges: vi.fn(),
    getSubscriptionPayments: vi.fn(),
    setTenantPlan: vi.fn(),
    recordSubscriptionPayment: vi.fn(),
    voidSubscriptionPayment: vi.fn(),
    setLimitOverrides: vi.fn(),
    setEnforcementEnabled: vi.fn(),
    generateTenantInvite: vi.fn(),
    getAllResetRequests: vi.fn(),
    reviewTenantResetRequest: vi.fn(),
    getSuperAdminAuditLogsPaged: vi.fn(),
  },
}));
vi.mock('../../../lib/supabase', () => ({ supabase: { from: h.from, rpc: h.rpc } }));
vi.mock('../../../services/api', () => ({ api: h.api }));

const PLANS = [
  { code: 'UMKM', name: 'UMKM', sort_order: 10, price_idr: 50000 },
  { code: 'RESTO', name: 'Resto', sort_order: 20, price_idr: 199000 },
  { code: 'CUSTOM', name: 'Custom', sort_order: 30, price_idr: null },
];
const T_RESTO = { id: 't-resto', name: 'qaresto', company_name: 'QA RESTO', status: 'active', created_at: '2026-12-20T00:00:00Z' };
const T_CUSTOM = { id: 't-custom', name: 'qacustom', company_name: 'QA CUSTOM', status: 'active', created_at: '2026-12-19T00:00:00Z' };
const T_NONE = { id: 't-none', name: 'qakosong', company_name: 'QA KOSONG', status: 'active', created_at: '2026-12-18T00:00:00Z' };
const SUBS = [
  { tenant_id: 't-resto', plan_code: 'RESTO', state: 'ACTIVE', trial_ends_at: null, period_start: '2026-12-01', period_end: '2099-01-15', grace_days: 7, limit_overrides: {}, note: null },
  { tenant_id: 't-custom', plan_code: 'CUSTOM', state: 'ACTIVE', trial_ends_at: null, period_start: null, period_end: null, grace_days: 7, limit_overrides: { max_branches: 5 }, note: 'kontrak tahunan' },
];
const PAYMENTS = [
  { id: 'pay-2', tenant_id: 't-resto', amount_idr: 199000, paid_at: '2026-12-15', period_start: '2026-12-15', period_end: '2027-01-15', method: 'TRANSFER', reference_note: 'TRX-2', voided_at: null, void_reason: null, created_at: '2026-12-15T03:00:00Z' },
  { id: 'pay-1', tenant_id: 't-resto', amount_idr: 199000, paid_at: '2026-11-15', period_start: '2026-11-15', period_end: '2026-12-15', method: 'QRIS', reference_note: null, voided_at: '2026-11-16T00:00:00Z', void_reason: 'salah nominal', created_at: '2026-11-15T03:00:00Z' },
];

// Query builder yang bisa di-await di titik mana pun, seperti PostgREST; mencatat payload insert/update.
const chain = (table, result) => {
  const c = {
    select: () => c, order: () => c, range: () => c, eq: () => c, delete: () => c,
    insert: (payload) => { h.inserts.push({ table, payload }); return c; },
    update: (payload) => { h.updates.push({ table, payload }); return c; },
    single: () => Promise.resolve({ data: { id: 't-new' }, error: null }),
    maybeSingle: () => Promise.resolve({ data: null, error: null }), // cek subdomain bentrok: tidak ada
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
  };
  return c;
};

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
  HTMLDialogElement.prototype.close = function close() { this.open = false; };
});

beforeEach(() => {
  h.inserts.length = 0;
  h.updates.length = 0;
  h.from.mockImplementation((table) => chain(table, { data: table === 'tenants' ? [T_RESTO, T_CUSTOM, T_NONE] : [], error: null }));
  h.rpc.mockResolvedValue({ data: true, error: null });
  h.api.getPlanCatalog.mockResolvedValue(PLANS);
  h.api.getTenantSubscriptions.mockResolvedValue(SUBS);
  h.api.getPlanSettings.mockResolvedValue([{ key: 'enforcement_enabled', value: false }]);
  h.api.getPlanSettingChanges.mockResolvedValue([]);
  h.api.getSubscriptionPayments.mockResolvedValue(PAYMENTS);
  h.api.getSuperAdminAuditLogsPaged.mockResolvedValue({ data: [], totalCount: 0 });
  h.api.setTenantPlan.mockResolvedValue({ effective_state: 'TRIAL' });
  h.api.recordSubscriptionPayment.mockResolvedValue({ period_end: '2027-02-15', effective_state: 'ACTIVE' });
  h.api.voidSubscriptionPayment.mockResolvedValue({ period_end: '2026-12-15', effective_state: 'ACTIVE' });
  h.api.setLimitOverrides.mockResolvedValue({ limit_overrides: {} });
  h.api.setEnforcementEnabled.mockResolvedValue({ key: 'enforcement_enabled', old_value: false, new_value: true });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  delete window.__bvConfirmHostMounted;
});

const renderTenants = async () => {
  await act(async () => { render(<><ConfirmDialogHost /><SuperAdminPanel tab="tenants" activeUser={{ role: 'Super Admin' }} /></>); });
  await screen.findByText('QA RESTO');
};
const rowOf = (name) => screen.getByText(name).closest('tr');
const openManager = async (company) => {
  await act(async () => { fireEvent.click(within(rowOf(company)).getByRole('button', { name: /Langganan/ })); });
  return screen.getByRole('dialog', { name: `Langganan ${company}` });
};
const confirmDialog = () => within(document.querySelector('dialog'));
const labelsOf = (els) => els.map((el) => (el.labels?.[0]?.textContent || el.getAttribute('aria-label') || '').trim());

describe('Daftar tenant: paket dan status dari langganan', () => {
  it('menampilkan nama paket dan status efektif per tenant, dan "Belum ada langganan" bila baris tidak ada', async () => {
    await renderTenants();
    const resto = within(rowOf('QA RESTO'));
    expect(resto.getByText('Resto')).toBeTruthy();
    expect(resto.getByText(/^Aktif/)).toBeTruthy();
    expect(within(rowOf('QA CUSTOM')).getByText('Custom')).toBeTruthy();
    expect(within(rowOf('QA KOSONG')).getByText('Belum ada langganan')).toBeTruthy();
  });

  it('gagal memuat data paket tidak mematikan daftar tenant dan tampil sebagai peringatan', async () => {
    h.api.getPlanCatalog.mockRejectedValue(new Error('Gagal memuat katalog paket: permission denied'));
    await renderTenants();
    expect((await screen.findByRole('alert')).textContent).toContain('permission denied');
    expect(screen.getByText('QA KOSONG')).toBeTruthy();
  });
});

describe('Form tenant: tidak ada kolom paket atau batas bebas (kriteria 5)', () => {
  it('Edit: tidak ada pilihan plan, Limit POS, maupun Limit Resep; payload update tidak memuat plan_type/pos_daily_limit/recipe_limit', async () => {
    await renderTenants();
    await act(async () => { fireEvent.click(within(rowOf('QA RESTO')).getByRole('button', { name: /Edit/ })); });
    const form = screen.getByRole('heading', { name: /Edit Konfigurasi Tenant/ }).parentElement;
    expect(within(form).queryByText(/Paket Langganan/i)).toBeNull();
    expect(within(form).queryByText(/Limit POS/i)).toBeNull();
    expect(within(form).queryByText(/Limit Resep/i)).toBeNull();
    expect(within(form).queryByRole('combobox')).toBeNull();
    expect(within(form).getByText(/dikelola lewat tombol Langganan/)).toBeTruthy();

    await act(async () => { fireEvent.click(within(form).getByRole('button', { name: 'Simpan Perubahan' })); });
    await waitFor(() => expect(h.updates).toHaveLength(1));
    const keys = Object.keys(h.updates[0].payload);
    expect(keys).not.toContain('plan_type');
    expect(keys).not.toContain('pos_daily_limit');
    expect(keys).not.toContain('recipe_limit');
  });

  it('Buat: satu-satunya kontrol paket adalah select dari katalog; insert tidak memuat kolom paket lalu paket disetel lewat RPC (uji coba)', async () => {
    await renderTenants();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Buat Tenant Baru/ })); });
    const form = screen.getByRole('heading', { name: /Daftarkan Tenant Baru/ }).parentElement;
    const select = within(form).getByLabelText(/Paket awal/);
    expect(select.tagName).toBe('SELECT');
    expect([...select.options].map((o) => o.text)).toEqual(['Tanpa langganan (setel nanti)', 'UMKM', 'Resto', 'Custom']);
    expect(select.value).toBe('RESTO');
    expect(within(form).queryByText(/Limit POS/i)).toBeNull();
    expect(within(form).queryByText(/Limit Resep/i)).toBeNull();

    fireEvent.change(within(form).getByPlaceholderText('e.g. umatis-resto'), { target: { value: 'tenantbaru' } });
    fireEvent.change(within(form).getByPlaceholderText('e.g. PT Umatis Resto & Venue'), { target: { value: 'Tenant Baru' } });
    await act(async () => { fireEvent.click(within(form).getByRole('button', { name: 'Simpan Perubahan' })); });

    await waitFor(() => expect(h.api.setTenantPlan).toHaveBeenCalledTimes(1));
    expect(h.api.setTenantPlan).toHaveBeenCalledWith({ tenantId: 't-new', plan: 'RESTO', state: 'TRIAL' });
    const insert = h.inserts.find((i) => i.table === 'tenants').payload;
    expect(insert).toMatchObject({ name: 'tenantbaru', company_name: 'Tenant Baru', status: 'active' });
    expect(Object.keys(insert)).not.toContain('plan_type');
    expect(Object.keys(insert)).not.toContain('pos_daily_limit');
    expect(Object.keys(insert)).not.toContain('recipe_limit');
  });

  it('Buat tanpa memilih paket: tidak memanggil RPC dan menyarankan tombol Langganan', async () => {
    await renderTenants();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Buat Tenant Baru/ })); });
    const form = screen.getByRole('heading', { name: /Daftarkan Tenant Baru/ }).parentElement;
    fireEvent.change(within(form).getByLabelText(/Paket awal/), { target: { value: '' } });
    fireEvent.change(within(form).getByPlaceholderText('e.g. umatis-resto'), { target: { value: 'tanpapaket' } });
    fireEvent.change(within(form).getByPlaceholderText('e.g. PT Umatis Resto & Venue'), { target: { value: 'Tanpa Paket' } });
    await act(async () => { fireEvent.click(within(form).getByRole('button', { name: 'Simpan Perubahan' })); });
    expect(await screen.findByText(/tanpa langganan/i)).toBeTruthy();
    expect(h.api.setTenantPlan).not.toHaveBeenCalled();
  });
});

describe('Panel Langganan satu tenant', () => {
  it('paket = select dari katalog; satu-satunya kolom teks bebas adalah Catatan dan Referensi', async () => {
    await renderTenants();
    const dlg = await openManager('QA RESTO');
    const planSelect = within(dlg).getByLabelText('Paket');
    expect(planSelect.tagName).toBe('SELECT');
    expect([...planSelect.options].map((o) => o.value)).toEqual(['UMKM', 'RESTO', 'CUSTOM']);
    expect(planSelect.value).toBe('RESTO');
    expect(labelsOf(within(dlg).getAllByRole('textbox'))).toEqual(['Catatan', 'Referensi']);
    expect(within(dlg).queryByLabelText(/Maks\./)).toBeNull();
    expect(within(dlg).queryByText(/Override batas/)).toBeNull();
  });

  it('paket CUSTOM: override hanya berupa kolom angka (tanpa kolom teks) dan dua kotak centang fitur', async () => {
    await renderTenants();
    const dlg = await openManager('QA CUSTOM');
    const section = within(within(dlg).getByRole('region', { name: 'Override batas Custom' }));
    expect(section.queryAllByRole('textbox')).toHaveLength(0);
    expect(labelsOf(section.getAllByRole('spinbutton'))).toEqual([
      'Maks. cabang aktif', 'Maks. akun aktif', 'Maks. resep', 'Maks. bahan unik', 'Maks. order kasir per hari', 'Buffer kasir (%)',
    ]);
    expect(section.getAllByRole('checkbox')).toHaveLength(2);
    expect(section.getByLabelText('Maks. cabang aktif').value).toBe('5');
    expect(section.getByLabelText('Maks. akun aktif').value).toBe('');
  });

  it('tenant tanpa langganan: peringatan, pembayaran terkunci, dan menyetel paket memanggil RPC set_tenant_plan', async () => {
    await renderTenants();
    const dlg = await openManager('QA KOSONG');
    expect(within(dlg).getByText(/Belum ada langganan/)).toBeTruthy();
    expect(within(dlg).getByRole('button', { name: 'Catat pembayaran' }).disabled).toBe(true);

    fireEvent.change(within(dlg).getByLabelText('Paket'), { target: { value: 'UMKM' } });
    fireEvent.change(within(dlg).getByLabelText('Catatan'), { target: { value: '  pilot  ' } });
    await act(async () => { fireEvent.click(within(dlg).getByRole('button', { name: 'Simpan paket' })); });
    await waitFor(() => expect(h.api.setTenantPlan).toHaveBeenCalledTimes(1));
    expect(h.api.setTenantPlan).toHaveBeenCalledWith({ tenantId: 't-none', plan: 'UMKM', state: 'TRIAL', trialEndsAt: null, periodEnd: null, note: 'pilot' });
  });

  it('mengubah paket yang sudah ada meminta konfirmasi dulu; batal tidak memanggil RPC, lanjut memanggil dengan akhir periode', async () => {
    await renderTenants();
    const dlg = await openManager('QA RESTO');
    fireEvent.change(within(dlg).getByLabelText('Paket'), { target: { value: 'UMKM' } });
    await act(async () => { fireEvent.click(within(dlg).getByRole('button', { name: 'Simpan paket' })); });
    await act(async () => { fireEvent.click(confirmDialog().getByRole('button', { name: 'Batal' })); });
    expect(h.api.setTenantPlan).not.toHaveBeenCalled();

    await act(async () => { fireEvent.click(within(dlg).getByRole('button', { name: 'Simpan paket' })); });
    await act(async () => { fireEvent.click(confirmDialog().getByRole('button', { name: 'Ubah paket' })); });
    await waitFor(() => expect(h.api.setTenantPlan).toHaveBeenCalledTimes(1));
    expect(h.api.setTenantPlan).toHaveBeenCalledWith({ tenantId: 't-resto', plan: 'UMKM', state: 'ACTIVE', trialEndsAt: null, periodEnd: '2099-01-15', note: null });
  });

  it('catat pembayaran: nominal dan bulan divalidasi di klien, lalu RPC dipanggil dengan nilai bilangan bulat', async () => {
    await renderTenants();
    const dlg = await openManager('QA RESTO');
    fireEvent.change(within(dlg).getByLabelText('Nominal (Rp)'), { target: { value: '199000.5' } });
    await act(async () => { fireEvent.submit(within(dlg).getByRole('form', { name: 'Catat pembayaran' })); });
    expect(h.api.recordSubscriptionPayment).not.toHaveBeenCalled();
    expect(await screen.findByText(/bilangan bulat rupiah/)).toBeTruthy();

    fireEvent.change(within(dlg).getByLabelText('Nominal (Rp)'), { target: { value: '199000' } });
    fireEvent.change(within(dlg).getByLabelText('Tanggal bayar'), { target: { value: '2026-12-28' } });
    fireEvent.change(within(dlg).getByLabelText('Jumlah bulan'), { target: { value: '2' } });
    fireEvent.change(within(dlg).getByLabelText('Metode'), { target: { value: 'QRIS' } });
    fireEvent.change(within(dlg).getByLabelText('Referensi'), { target: { value: ' TRX-9 ' } });
    await act(async () => { fireEvent.submit(within(dlg).getByRole('form', { name: 'Catat pembayaran' })); });
    await waitFor(() => expect(h.api.recordSubscriptionPayment).toHaveBeenCalledTimes(1));
    expect(h.api.recordSubscriptionPayment).toHaveBeenCalledWith({
      tenantId: 't-resto', amount: 199000, paidAt: '2026-12-28', months: 2, method: 'QRIS', reference: 'TRX-9',
    });
    expect(await screen.findByText(/Periode berakhir 2027-02-15/)).toBeTruthy();
  });

  it('riwayat: pembayaran berlaku punya tombol Batalkan, yang sudah dibatalkan menampilkan alasannya tanpa tombol', async () => {
    await renderTenants();
    const dlg = await openManager('QA RESTO');
    const history = within(within(dlg).getByRole('region', { name: 'Riwayat pembayaran' }));
    expect(history.getAllByRole('button', { name: 'Batalkan' })).toHaveLength(1);
    expect(history.getByText('Dibatalkan: salah nominal')).toBeTruthy();
    expect(history.getByText('TRX-2')).toBeTruthy();
  });

  it('batalkan pembayaran: alasan wajib diisi, lalu RPC void dipanggil dengan id dan alasan', async () => {
    await renderTenants();
    const dlg = await openManager('QA RESTO');
    await act(async () => { fireEvent.click(within(dlg).getByRole('button', { name: 'Batalkan' })); });
    const confirm = confirmDialog().getByRole('button', { name: 'Batalkan pembayaran' });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(confirmDialog().getByRole('textbox'), { target: { value: '   ' } });
    expect(confirm.disabled).toBe(true);
    expect(h.api.voidSubscriptionPayment).not.toHaveBeenCalled();
    fireEvent.change(confirmDialog().getByRole('textbox'), { target: { value: 'dobel catat' } });
    expect(confirm.disabled).toBe(false);
    await act(async () => { fireEvent.click(confirm); });
    await waitFor(() => expect(h.api.voidSubscriptionPayment).toHaveBeenCalledWith('pay-2', 'dobel catat'));
    expect(await screen.findByText(/Akhir periode sekarang 2026-12-15/)).toBeTruthy();
  });

  it('simpan override: kolom kosong dilewati, angka valid dikirim, fitur dimatikan dikirim lengkap (kedua kunci)', async () => {
    await renderTenants();
    const dlg = await openManager('QA CUSTOM');
    const section = within(within(dlg).getByRole('region', { name: 'Override batas Custom' }));
    fireEvent.change(section.getByLabelText('Maks. akun aktif'), { target: { value: '12' } });
    fireEvent.change(section.getByLabelText('Buffer kasir (%)'), { target: { value: '20' } });
    fireEvent.click(section.getByLabelText(/Alur PO/));
    await act(async () => { fireEvent.click(section.getByRole('button', { name: 'Simpan override' })); });
    await waitFor(() => expect(h.api.setLimitOverrides).toHaveBeenCalledTimes(1));
    expect(h.api.setLimitOverrides).toHaveBeenCalledWith('t-custom', {
      max_branches: 5, max_active_users: 12, pos_soft_buffer_pct: 20, features: { central_ibt: true, po_flow: false },
    });
  });

  it('override tidak valid (negatif, desimal, buffer di atas 100) ditolak di klien tanpa memanggil RPC; Kosongkan mengirim objek kosong', async () => {
    await renderTenants();
    const dlg = await openManager('QA CUSTOM');
    const section = within(within(dlg).getByRole('region', { name: 'Override batas Custom' }));
    for (const [label, value] of [['Maks. cabang aktif', '-1'], ['Maks. resep', '1.5'], ['Buffer kasir (%)', '101']]) {
      fireEvent.change(section.getByLabelText('Maks. cabang aktif'), { target: { value: '5' } });
      fireEvent.change(section.getByLabelText(label), { target: { value } });
      await act(async () => { fireEvent.click(section.getByRole('button', { name: 'Simpan override' })); });
      fireEvent.change(section.getByLabelText(label), { target: { value: '' } });
    }
    expect(h.api.setLimitOverrides).not.toHaveBeenCalled();

    await act(async () => { fireEvent.click(section.getByRole('button', { name: 'Kosongkan override' })); });
    await waitFor(() => expect(h.api.setLimitOverrides).toHaveBeenCalledWith('t-custom', {}));
  });

  it('penolakan dari server (bukan Super Admin, validasi) tampil sebagai pesan galat dan tidak menutup panel', async () => {
    h.api.recordSubscriptionPayment.mockRejectedValue(new Error('Hanya Super Admin yang dapat mengelola langganan.'));
    await renderTenants();
    const dlg = await openManager('QA RESTO');
    fireEvent.change(within(dlg).getByLabelText('Nominal (Rp)'), { target: { value: '50000' } });
    await act(async () => { fireEvent.submit(within(dlg).getByRole('form', { name: 'Catat pembayaran' })); });
    expect(await screen.findByText('Hanya Super Admin yang dapat mengelola langganan.')).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Langganan QA RESTO' })).toBeTruthy();
  });
});

describe('Saklar penegakan global', () => {
  it('menampilkan MATI, meminta konfirmasi, lalu memanggil RPC dan menampilkan NYALA', async () => {
    await renderTenants();
    expect(screen.getByTestId('enforcement-state').textContent).toBe('MATI');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Nyalakan' })); });
    await act(async () => { fireEvent.click(confirmDialog().getByRole('button', { name: 'Batal' })); });
    expect(h.api.setEnforcementEnabled).not.toHaveBeenCalled();

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Nyalakan' })); });
    await act(async () => { fireEvent.click(confirmDialog().getByRole('button', { name: 'Nyalakan' })); });
    await waitFor(() => expect(h.api.setEnforcementEnabled).toHaveBeenCalledWith(true));
    await waitFor(() => expect(screen.getByTestId('enforcement-state').textContent).toBe('NYALA'));
  });

  // Pemicu penegakan (TP-3) sudah terpasang di database, jadi teks saklar harus menyatakan efeknya langsung berlaku.
  it('teks dan konfirmasi saklar menyatakan batas langsung berlaku, bukan sekadar menyimpan nilai', async () => {
    await renderTenants();
    expect(screen.getByText(/Saat NYALA, batas dan fitur paket langsung berlaku/)).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Nyalakan' })); });
    expect(confirmDialog().getByText(/langsung dibatasi/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/belum terpasang|hanya menyimpan nilai|pemicu penegakan terpasang/);
  });

  // PL-12 opsi D: jejak perubahan saklar (plan_setting_changes) ditampilkan, 5 terakhir.
  it('riwayat saklar: kosong, berisi (waktu WIB dan perubahan nilai), dan gagal dimuat tidak menyembunyikan saklar', async () => {
    await renderTenants();
    expect(h.api.getPlanSettingChanges).toHaveBeenCalledWith(5);
    expect(within(screen.getByTestId('enforcement-history')).getByText('Belum ada perubahan tercatat.')).toBeTruthy();
    cleanup();

    h.api.getPlanSettingChanges.mockResolvedValue([
      { id: 'c2', key: 'enforcement_enabled', old_value: true, new_value: false, changed_by: 'sa', changed_at: '2026-12-28T08:05:00Z' },
      { id: 'c1', key: 'enforcement_enabled', old_value: false, new_value: true, changed_by: 'sa', changed_at: '2026-12-28T08:00:00Z' },
      { id: 'c0', key: 'enforcement_enabled', old_value: null, new_value: false, changed_by: 'sa', changed_at: '2026-12-27T01:00:00Z' },
    ]);
    await renderTenants();
    const items = within(screen.getByTestId('enforcement-history')).getAllByRole('listitem').map((li) => li.textContent);
    expect(items).toHaveLength(3);
    expect(items[0]).toContain('15.05'); // 08:05 UTC = 15:05 WIB
    expect(items[0]).toContain('WIB');
    expect(items[0]).toContain('NYALA -> MATI');
    expect(items[1]).toContain('MATI -> NYALA');
    expect(items[2]).toContain('belum ada -> MATI');
    cleanup();

    h.api.getPlanSettingChanges.mockRejectedValue(new Error('relation "plan_setting_changes" does not exist'));
    await renderTenants();
    expect(within(screen.getByTestId('enforcement-history')).getByText('Riwayat belum dapat dimuat.')).toBeTruthy();
    expect(screen.getByTestId('enforcement-state').textContent).toBe('MATI');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('riwayat dimuat ulang setelah saklar diubah', async () => {
    await renderTenants();
    const before = h.api.getPlanSettingChanges.mock.calls.length;
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Nyalakan' })); });
    await act(async () => { fireEvent.click(confirmDialog().getByRole('button', { name: 'Nyalakan' })); });
    await waitFor(() => expect(h.api.setEnforcementEnabled).toHaveBeenCalledWith(true));
    await waitFor(() => expect(h.api.getPlanSettingChanges.mock.calls.length).toBe(before + 1));
  });
});
