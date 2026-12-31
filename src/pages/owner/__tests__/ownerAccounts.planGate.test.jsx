// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { customGrandfathered, forNonOwner, umkm, withUsage } from '../../../services/__tests__/entitlementFixtures';

const h = vi.hoisted(() => ({
  getMyEntitlements: vi.fn(),
  getBranches: vi.fn(),
  staff: { list: vi.fn(), listInvites: vi.fn(), invite: vi.fn(), save: vi.fn() },
  auth: { activeUser: { id: 'owner-1' } },
}));
vi.mock('../../../services/api', () => ({ api: { getMyEntitlements: h.getMyEntitlements, getBranches: h.getBranches } }));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => h.auth }));
vi.mock('../../../utils/confirmDialog', () => ({ confirmAction: vi.fn().mockResolvedValue(true) }));
vi.mock('../../../services/modules/staffAccounts', async (importOriginal) => ({
  ...(await importOriginal()),
  staffAccounts: h.staff,
}));

import OwnerAccounts from '../OwnerAccounts';
import { resetEntitlementsStore } from '../../../hooks/useEntitlements';

const BRANCH = { id: 'b1', name: 'BSD', is_active: true, is_central: false };
const STAFF = [{ id: 's1', name: 'Head BSD', email: 'hb@example.test', role: 'Head Bar', branch_id: 'b1', is_active: true }];

beforeEach(() => {
  resetEntitlementsStore();
  h.getMyEntitlements.mockReset();
  h.getBranches.mockReset().mockResolvedValue([BRANCH]);
  h.staff.list.mockReset().mockResolvedValue(STAFF);
  h.staff.listInvites.mockReset().mockResolvedValue([]);
  h.staff.invite.mockReset();
  h.staff.save.mockReset();
  h.auth.activeUser = { id: 'owner-1' };
});
afterEach(cleanup);

const inviteButton = () => screen.getByRole('button', { name: /Undang Akun/ });

describe('TP-4 pra-cek undangan akun di Kelola Akun', () => {
  it('di batas akun aktif: tombol Undang Akun mati dan alasan jelas tampil', async () => {
    h.getMyEntitlements.mockResolvedValue(withUsage(umkm(), { users: 3 }));
    render(<OwnerAccounts />);
    const notice = await screen.findByTestId('invite-gate');
    expect(notice.textContent).toContain('Batas akun aktif pada paket Anda (3) sudah tercapai');
    expect(notice.textContent).toContain('menaikkan paket');
    expect(inviteButton().disabled).toBe(true);
  });

  it('di bawah batas: tombol aktif dan tidak ada peringatan', async () => {
    h.getMyEntitlements.mockResolvedValue(withUsage(umkm(), { users: 2 }));
    render(<OwnerAccounts />);
    await waitFor(() => expect(h.getMyEntitlements).toHaveBeenCalled());
    await waitFor(() => expect(inviteButton().disabled).toBe(false));
    expect(screen.queryByTestId('invite-gate')).toBeNull();
  });

  it('saklar mati atau paket tanpa batas akun: tidak memblokir', async () => {
    h.getMyEntitlements.mockResolvedValue(withUsage(umkm({ enforcement_enabled: false }), { users: 3 }));
    const first = render(<OwnerAccounts />);
    await waitFor(() => expect(h.getMyEntitlements).toHaveBeenCalled());
    await waitFor(() => expect(inviteButton().disabled).toBe(false));
    expect(screen.queryByTestId('invite-gate')).toBeNull();
    first.unmount();
    resetEntitlementsStore();
    h.getMyEntitlements.mockResolvedValue(customGrandfathered());
    render(<OwnerAccounts />);
    await waitFor(() => expect(inviteButton().disabled).toBe(false));
    expect(screen.queryByTestId('invite-gate')).toBeNull();
  });

  it('gagal memuat paket: gagal terbuka, undangan tetap bisa dibuat', async () => {
    h.getMyEntitlements.mockRejectedValue(new Error('jaringan'));
    render(<OwnerAccounts />);
    await waitFor(() => expect(h.getMyEntitlements).toHaveBeenCalled());
    await waitFor(() => expect(inviteButton().disabled).toBe(false));
    expect(screen.queryByTestId('invite-gate')).toBeNull();
  });

  it('tanpa data pemakaian (bukan Owner): tidak memblokir', async () => {
    h.getMyEntitlements.mockResolvedValue(forNonOwner(withUsage(umkm(), { users: 3 })));
    render(<OwnerAccounts />);
    await waitFor(() => expect(h.getMyEntitlements).toHaveBeenCalled());
    await waitFor(() => expect(inviteButton().disabled).toBe(false));
  });

  it('undangan yang masih menunggu dan memenuhi sisa slot hanya memberi catatan', async () => {
    h.getMyEntitlements.mockResolvedValue(withUsage(umkm(), { users: 2 }));
    h.staff.listInvites.mockResolvedValue([{ id: 'i1', email: 'x@example.test', used_at: null, expires_at: '2999-01-01T00:00:00Z' }]);
    render(<OwnerAccounts />);
    expect((await screen.findByTestId('invite-gate-note')).textContent).toContain('1 undangan masih menunggu');
    expect(inviteButton().disabled).toBe(false);
  });

  it('penolakan server PLAN_LIMIT saat membuat undangan menjadi ajakan menaikkan paket, bukan galat mentah', async () => {
    h.getMyEntitlements.mockResolvedValue(withUsage(umkm(), { users: 1 }));
    h.staff.invite.mockRejectedValue(new Error('PLAN_LIMIT|users|3|3'));
    render(<OwnerAccounts />);
    await waitFor(() => expect(inviteButton().disabled).toBe(false));
    fireEvent.click(inviteButton());
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'baru@example.test' } });
    fireEvent.change(screen.getByLabelText('Cabang tugas'), { target: { value: 'b1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Buat undangan' }));
    const alert = await screen.findByText(/Batas akun aktif pada paket Anda \(3\) sudah tercapai\. Hubungi admin Barventis untuk menaikkan paket/);
    expect(alert.textContent).not.toContain('PLAN_LIMIT|');
  });

  it('galat selain paket tetap tampil apa adanya', async () => {
    h.getMyEntitlements.mockResolvedValue(withUsage(umkm(), { users: 1 }));
    h.staff.invite.mockRejectedValue(new Error('Email sudah terdaftar.'));
    render(<OwnerAccounts />);
    await waitFor(() => expect(inviteButton().disabled).toBe(false));
    fireEvent.click(inviteButton());
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'baru@example.test' } });
    fireEvent.change(screen.getByLabelText('Cabang tugas'), { target: { value: 'b1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Buat undangan' }));
    expect(await screen.findByText('Email sudah terdaftar.')).toBeTruthy();
  });
});
