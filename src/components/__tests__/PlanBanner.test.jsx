// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { customGrandfathered, forNonOwner, resto, umkm, withUsage } from '../../services/__tests__/entitlementFixtures';

const h = vi.hoisted(() => ({ getMyEntitlements: vi.fn(), auth: { activeUser: { id: 'owner-1' } } }));
vi.mock('../../services/api', () => ({ api: { getMyEntitlements: h.getMyEntitlements } }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => h.auth }));

import PlanBanner from '../PlanBanner';
import { resetEntitlementsStore } from '../../hooks/useEntitlements';

const mount = () => render(<MemoryRouter><PlanBanner basePath="/dashboard" /></MemoryRouter>);

beforeEach(() => {
  resetEntitlementsStore();
  sessionStorage.clear();
  h.getMyEntitlements.mockReset();
  h.auth.activeUser = { id: 'owner-1' };
});
afterEach(cleanup);

describe('TP-4 PlanBanner', () => {
  it('GRACE tampil sebagai pemberitahuan dengan tautan ke halaman Langganan', async () => {
    h.getMyEntitlements.mockResolvedValue(resto({ state: 'GRACE', days_left: -2 }));
    mount();
    expect(await screen.findByText('Masa langganan sudah berakhir.')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('5 hari lagi');
    expect(screen.getByRole('link', { name: 'Lihat paket' }).getAttribute('href')).toBe('/dashboard/langganan');
  });

  it('kuota kasir 80% tampil; 79% tidak tampil', async () => {
    h.getMyEntitlements.mockResolvedValue(withUsage(umkm(), { pos_orders_today: 120 }));
    mount();
    expect(await screen.findByText('Kuota transaksi kasir hari ini hampir habis.')).toBeTruthy();
    cleanup();
    resetEntitlementsStore();
    h.getMyEntitlements.mockResolvedValue(withUsage(umkm(), { pos_orders_today: 119 }));
    mount();
    await waitFor(() => expect(h.getMyEntitlements).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId('plan-banners')).toBeNull();
  });

  it('banner yang ditutup tidak muncul lagi setelah halaman dibuka ulang (sesi yang sama)', async () => {
    h.getMyEntitlements.mockResolvedValue(withUsage(umkm(), { pos_orders_today: 150 }));
    const first = mount();
    expect(await screen.findByText('Kuota transaksi kasir hari ini terlampaui.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tutup pemberitahuan' }));
    expect(screen.queryByText('Kuota transaksi kasir hari ini terlampaui.')).toBeNull();
    first.unmount();
    mount();
    await waitFor(() => expect(h.getMyEntitlements).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText('Kuota transaksi kasir hari ini terlampaui.')).toBeNull();
  });

  it('banner batas keras kasir dan SUSPENDED tidak dapat ditutup dan bersifat peringatan penting', async () => {
    h.getMyEntitlements.mockResolvedValue(withUsage(umkm({ state: 'SUSPENDED', days_left: -30 }), { pos_orders_today: 165 }));
    mount();
    await screen.findByText('Langganan ditangguhkan.');
    expect(screen.getByText('Batas transaksi kasir hari ini tercapai.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Tutup pemberitahuan' })).toBeNull();
    expect(screen.getAllByRole('alert')).toHaveLength(2);
  });

  it('CUSTOM tanpa akhir periode, saklar mati, dan peran non-Owner: tidak ada banner', async () => {
    for (const ent of [
      customGrandfathered(),
      umkm({ state: 'GRACE', days_left: -2, enforcement_enabled: false }),
      forNonOwner(umkm({ state: 'GRACE', days_left: -2 })),
    ]) {
      cleanup();
      resetEntitlementsStore();
      h.getMyEntitlements.mockReset();
      h.getMyEntitlements.mockResolvedValue(ent);
      mount();
      await waitFor(() => expect(h.getMyEntitlements).toHaveBeenCalled());
      await new Promise((r) => setTimeout(r, 20));
      expect(screen.queryByTestId('plan-banners')).toBeNull();
    }
  });

  it('gagal memuat: tidak menampilkan apa pun (gagal terbuka)', async () => {
    h.getMyEntitlements.mockRejectedValue(new Error('jaringan'));
    mount();
    await waitFor(() => expect(h.getMyEntitlements).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByTestId('plan-banners')).toBeNull();
  });
});
