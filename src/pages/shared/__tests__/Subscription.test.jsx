// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { customGrandfathered, resto, umkm, withUsage } from '../../../services/__tests__/entitlementFixtures';

const h = vi.hoisted(() => ({ getMyEntitlements: vi.fn(), auth: { activeUser: { id: 'owner-1' } } }));
vi.mock('../../../services/api', () => ({ api: { getMyEntitlements: h.getMyEntitlements } }));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => h.auth }));

import Subscription from '../Subscription';
import { resetEntitlementsStore } from '../../../hooks/useEntitlements';

const meterText = (key) => within(screen.getByTestId(`meter-${key}`)).getByText((_, el) => el.className === 'subscription__meter-value').textContent;

beforeEach(() => {
  resetEntitlementsStore();
  h.getMyEntitlements.mockReset();
  h.auth.activeUser = { id: 'owner-1' };
});
afterEach(cleanup);

describe('TP-4 halaman Langganan', () => {
  it('meter menampilkan nilai yang sama dengan get_my_entitlements_v1', async () => {
    h.getMyEntitlements.mockResolvedValue(umkm({ usage: { branches: 1, users: 2, recipes: 40, materials: 120, pos_orders_today: 30 } }));
    render(<Subscription />);
    await screen.findByText('Pemakaian');
    expect(meterText('branches')).toBe('1 dari 1');
    expect(meterText('users')).toBe('2 dari 3');
    expect(meterText('recipes')).toBe('40 dari 100');
    expect(meterText('materials')).toBe('120 dari 300');
    expect(meterText('pos_orders')).toBe('30 dari 150');
    const bar = within(screen.getByTestId('meter-users')).getByRole('progressbar');
    expect(bar.getAttribute('aria-valuenow')).toBe('67');
    expect(bar.getAttribute('aria-valuetext')).toBe('2 dari 3');
  });

  it('nama paket, status, dan masa berlaku tampil', async () => {
    h.getMyEntitlements.mockResolvedValue(resto({ period_end: '2027-01-29', days_left: 31 }));
    render(<Subscription />);
    await screen.findByText('Pemakaian');
    expect(screen.getByText('Resto')).toBeTruthy();
    expect(screen.getByTestId('state-chip').textContent).toBe('Aktif');
    expect(screen.getByTestId('validity').textContent).toBe('Berlaku sampai 29 Januari 2027 (31 hari lagi)');
  });

  it('batas NULL ditampilkan "tanpa batas" tanpa bilah kemajuan', async () => {
    h.getMyEntitlements.mockResolvedValue(customGrandfathered());
    render(<Subscription />);
    await screen.findByText('Pemakaian');
    expect(meterText('recipes')).toBe('40 (tanpa batas)');
    expect(screen.queryAllByRole('progressbar')).toHaveLength(0);
    expect(screen.getByTestId('validity').textContent).toBe('Tanpa akhir periode (sesuai kontrak)');
  });

  it('daftar fitur menandai Termasuk dan Tidak termasuk sesuai paket', async () => {
    h.getMyEntitlements.mockResolvedValue(umkm());
    render(<Subscription />);
    await screen.findByText('Fitur');
    expect(within(screen.getByTestId('feature-central_ibt')).getByText('Tidak termasuk')).toBeTruthy();
    expect(within(screen.getByTestId('feature-po_flow')).getByText('Tidak termasuk')).toBeTruthy();
    cleanup();
    resetEntitlementsStore();
    h.getMyEntitlements.mockResolvedValue(resto());
    render(<Subscription />);
    await screen.findByText('Fitur');
    expect(within(screen.getByTestId('feature-central_ibt')).getByText('Termasuk')).toBeTruthy();
  });

  it('meter penuh dan melebihi batas diberi status, dan over_limit dijelaskan', async () => {
    const ent = withUsage(umkm({ over_limit: [{ resource: 'recipes', limit: 100, current: 130 }] }), { recipes: 130, users: 3 });
    h.getMyEntitlements.mockResolvedValue(ent);
    render(<Subscription />);
    await screen.findByText('Pemakaian');
    expect(within(screen.getByTestId('meter-recipes')).getByText('Melebihi batas')).toBeTruthy();
    expect(within(screen.getByTestId('meter-users')).getByText('Penuh')).toBeTruthy();
    expect(screen.getByTestId('over-limit').textContent).toContain('resep (130 dari 100)');
    expect(screen.getByTestId('over-limit').textContent).toContain('Data yang ada tetap aman');
  });

  it('kuota kasir menyebut batas keras dengan kelonggaran', async () => {
    h.getMyEntitlements.mockResolvedValue(umkm());
    render(<Subscription />);
    await screen.findByText('Pemakaian');
    expect(within(screen.getByTestId('meter-pos_orders')).getByText(/Kelonggaran sampai 165 transaksi/)).toBeTruthy();
  });

  it('saklar mati: ada catatan bahwa angka hanya pemantauan; saklar menyala: tidak ada catatan', async () => {
    h.getMyEntitlements.mockResolvedValue(umkm({ enforcement_enabled: false }));
    render(<Subscription />);
    expect((await screen.findByTestId('enforcement-off')).textContent).toContain('belum diberlakukan');
    cleanup();
    resetEntitlementsStore();
    h.getMyEntitlements.mockResolvedValue(umkm({ enforcement_enabled: true }));
    render(<Subscription />);
    await screen.findByText('Pemakaian');
    expect(screen.queryByTestId('enforcement-off')).toBeNull();
  });

  it('SUSPENDED dan GRACE tampil dengan label status yang tepat', async () => {
    h.getMyEntitlements.mockResolvedValue(resto({ state: 'SUSPENDED', days_left: -40, period_end: '2026-11-19' }));
    render(<Subscription />);
    await screen.findByText('Pemakaian');
    expect(screen.getByTestId('state-chip').textContent).toBe('Ditangguhkan');
    expect(screen.getAllByRole('alert').some((n) => n.textContent.includes('Data yang ada tetap aman'))).toBe(true);
    cleanup();
    resetEntitlementsStore();
    h.getMyEntitlements.mockResolvedValue(resto({ state: 'GRACE', days_left: -2, period_end: '2026-12-27' }));
    render(<Subscription />);
    await screen.findByText('Pemakaian');
    expect(screen.getByTestId('state-chip').textContent).toBe('Masa tenggang');
  });

  it('tenant tanpa langganan diberi penjelasan, bukan halaman kosong', async () => {
    h.getMyEntitlements.mockResolvedValue({ has_subscription: false, state: 'ACTIVE', limits: {}, features: {}, enforcement_enabled: false });
    render(<Subscription />);
    expect(await screen.findByText(/belum terhubung ke paket langganan/)).toBeTruthy();
  });

  it('gagal memuat: pesan jelas, menu tidak berubah, dan tombol Coba lagi memuat ulang', async () => {
    h.getMyEntitlements.mockRejectedValueOnce(new Error('Gagal memuat paket langganan: jaringan putus'));
    h.getMyEntitlements.mockResolvedValueOnce(resto());
    render(<Subscription />);
    expect((await screen.findByRole('alert')).textContent).toContain('Menu dan fitur Anda tidak berubah');
    fireEvent.click(screen.getByRole('button', { name: /Coba lagi/ }));
    expect(await screen.findByText('Pemakaian')).toBeTruthy();
  });

  it('angka dimuat ulang setiap halaman dibuka dan lewat tombol Muat ulang', async () => {
    h.getMyEntitlements.mockResolvedValueOnce(umkm());
    render(<Subscription />);
    await screen.findByText('Pemakaian');
    const callsAfterOpen = h.getMyEntitlements.mock.calls.length;
    expect(callsAfterOpen).toBeGreaterThanOrEqual(1);
    h.getMyEntitlements.mockResolvedValueOnce(withUsage(umkm(), { users: 3 }));
    fireEvent.click(screen.getByRole('button', { name: /Muat ulang/ }));
    await waitFor(() => expect(meterText('users')).toBe('3 dari 3'));
  });
});
