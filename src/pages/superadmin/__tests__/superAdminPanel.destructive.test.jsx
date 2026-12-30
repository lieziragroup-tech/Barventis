// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import SuperAdminPanel from '../SuperAdminPanel';
import ConfirmDialogHost from '../../../components/shared/ConfirmDialogHost';

const { from, rpc, reviewTenantResetRequest, getAllResetRequests } = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  reviewTenantResetRequest: vi.fn(),
  getAllResetRequests: vi.fn(),
}));

vi.mock('../../../lib/supabase', () => ({ supabase: { from, rpc } }));
vi.mock('../../../services/api', () => ({
  api: {
    reviewTenantResetRequest,
    getAllResetRequests,
    generateTenantInvite: vi.fn(),
    getSuperAdminAuditLogsPaged: vi.fn().mockResolvedValue({ data: [], totalCount: 0 }),
  },
}));

const FIXTURE_TENANT = { id: 't-fixture', name: 'qafixture20des', company_name: 'QA FIXTURE 20DES', status: 'active', plan_type: 'LANGKAH_AWAL', created_at: '2026-12-20T00:00:00Z' };
const SYSTEM_TENANT = { id: 't-system', name: 'superadmin', company_name: 'Barventis System Management', status: 'active', plan_type: 'LANGKAH_AWAL', created_at: '2026-07-20T00:00:00Z' };

// Query builder yang bisa di-await di titik mana pun, seperti PostgREST.
const chain = (result) => {
  const c = {
    select: () => c, order: () => c, range: () => c, eq: () => c, update: () => c, insert: () => c, delete: () => c,
    maybeSingle: () => Promise.resolve(result),
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
  };
  return c;
};

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
  HTMLDialogElement.prototype.close = function close() { this.open = false; };
});

beforeEach(() => {
  from.mockImplementation((table) => chain({ data: table === 'tenants' ? [SYSTEM_TENANT, FIXTURE_TENANT] : [], error: null }));
  rpc.mockResolvedValue({ data: true, error: null });
  getAllResetRequests.mockResolvedValue([{
    id: 'req-1', tenant_id: 't-fixture', status: 'PENDING', created_at: '2026-12-20T01:00:00Z',
    reset_pos: true, reset_stock_history: true, reset_purchasing: true, reset_recipes: false, reset_materials: false,
    tenants: { company_name: 'QA FIXTURE 20DES', name: 'qafixture20des' },
    requester: { name: 'Pemohon', email: 'pemohon@example.test' },
  }]);
  reviewTenantResetRequest.mockResolvedValue({ id: 'req-1', status: 'COMPLETED' });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  delete window.__bvConfirmHostMounted;
});

const renderPanel = async (tab) => {
  await act(async () => {
    render(<><ConfirmDialogHost /><SuperAdminPanel tab={tab} activeUser={{ role: 'Super Admin' }} /></>);
  });
};

describe('Persetujuan reset tenant (tab reset-approvals)', () => {
  it('setujui: nama resto wajib diketik persis, lalu RPC dipanggil dan hasil COMPLETED ditampilkan sukses', async () => {
    await renderPanel('reset-approvals');
    await screen.findByText('QA FIXTURE 20DES');

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Setujui & Hapus/ })); });
    const confirm = screen.getByRole('button', { name: 'Setujui & hapus data' });
    expect(confirm.disabled).toBe(true);

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Revisi sesuai catatan review' } });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'QA FIXTURE 20DE' } });
    expect(confirm.disabled).toBe(true);
    expect(reviewTenantResetRequest).not.toHaveBeenCalled();

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'QA FIXTURE 20DES' } });
    expect(confirm.disabled).toBe(false);
    await act(async () => { fireEvent.click(confirm); });

    await waitFor(() => expect(reviewTenantResetRequest).toHaveBeenCalledWith('req-1', true));
    expect(await screen.findByText('Reset untuk "QA FIXTURE 20DES" berhasil dieksekusi.')).toBeTruthy();
    expect(screen.queryByText(/GAGAL dieksekusi/)).toBeNull();
  });

  it('batal pada dialog tidak memanggil RPC', async () => {
    await renderPanel('reset-approvals');
    await screen.findByText('QA FIXTURE 20DES');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Setujui & Hapus/ })); });
    await act(async () => { fireEvent.click(within(document.querySelector('dialog')).getByRole('button', { name: 'Batal' })); });
    expect(reviewTenantResetRequest).not.toHaveBeenCalled();
  });

  it('tolak dengan alasan memanggil RPC dengan approve=false', async () => {
    reviewTenantResetRequest.mockResolvedValue({ id: 'req-1', status: 'REJECTED' });
    await renderPanel('reset-approvals');
    await screen.findByText('QA FIXTURE 20DES');
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Tolak' })); });
    fireEvent.change(screen.getByPlaceholderText('Alasan penolakan (opsional)...'), { target: { value: 'data masih dipakai' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Kirim Penolakan' })); });
    await waitFor(() => expect(reviewTenantResetRequest).toHaveBeenCalledWith('req-1', false, 'data masih dipakai'));
    expect(await screen.findByText('Permintaan reset ditolak.')).toBeTruthy();
  });

  it('riwayat berstatus COMPLETED tampil sebagai Disetujui & Dieksekusi', async () => {
    getAllResetRequests.mockResolvedValue([{
      id: 'req-2', tenant_id: 't-fixture', status: 'COMPLETED', created_at: '2026-12-20T01:00:00Z',
      reset_pos: true, reset_stock_history: false, reset_purchasing: false, reset_recipes: false, reset_materials: false,
      tenants: { company_name: 'QA FIXTURE 20DES', name: 'qafixture20des' }, requester: null,
    }]);
    await renderPanel('reset-approvals');
    await screen.findByText('QA FIXTURE 20DES');
    // Badge memakai label yang sama dengan kartu ringkasan, dan tidak jatuh ke label mentah.
    expect(screen.getAllByText('Disetujui & Dieksekusi').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('COMPLETED')).toBeNull();
  });
});

describe('Hapus permanen tenant (tab tenants)', () => {
  const fixtureRow = () => screen.getByText('QA FIXTURE 20DES').closest('tr');

  it('nama tenant wajib diketik persis sebelum RPC delete_tenant_permanently dipanggil', async () => {
    await renderPanel('tenants');
    await screen.findByText('QA FIXTURE 20DES');

    await act(async () => { fireEvent.click(within(fixtureRow()).getByRole('button', { name: /Hapus/ })); });
    const confirm = screen.getByRole('button', { name: 'Hapus permanen' });
    expect(confirm.disabled).toBe(true);

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Revisi sesuai catatan review' } });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'QA FIXTURE 20DES' } }); // nama bisnis, bukan subdomain
    expect(confirm.disabled).toBe(true);
    expect(rpc).not.toHaveBeenCalledWith('delete_tenant_permanently', expect.anything());

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'qafixture20des' } });
    expect(confirm.disabled).toBe(false);
    await act(async () => { fireEvent.click(confirm); });

    await waitFor(() => expect(rpc).toHaveBeenCalledWith('delete_tenant_permanently', { p_tenant_id: 't-fixture' }));
    expect(await screen.findByText(/beserta seluruh datanya berhasil dihapus permanen/)).toBeTruthy();
  });

  it('batal tidak menghapus apa pun dan tenant sistem tidak dapat dihapus', async () => {
    await renderPanel('tenants');
    await screen.findByText('QA FIXTURE 20DES');
    await act(async () => { fireEvent.click(within(fixtureRow()).getByRole('button', { name: /Hapus/ })); });
    await act(async () => { fireEvent.click(within(document.querySelector('dialog')).getByRole('button', { name: 'Batal' })); });
    expect(rpc).not.toHaveBeenCalledWith('delete_tenant_permanently', expect.anything());

    const systemRow = screen.getByText('Barventis System Management').closest('tr');
    expect(within(systemRow).getByRole('button', { name: /Hapus/ }).disabled).toBe(true);
  });
});
