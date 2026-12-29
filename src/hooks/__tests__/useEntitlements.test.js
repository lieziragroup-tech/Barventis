// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { customGrandfathered, resto, umkm } from '../../services/__tests__/entitlementFixtures';

const h = vi.hoisted(() => ({ getMyEntitlements: vi.fn(), auth: { activeUser: { id: 'user-1' } } }));
vi.mock('../../services/api', () => ({ api: { getMyEntitlements: h.getMyEntitlements } }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => h.auth }));

import { resetEntitlementsStore, useEntitlements } from '../useEntitlements';

beforeEach(() => {
  resetEntitlementsStore();
  h.getMyEntitlements.mockReset();
  h.auth.activeUser = { id: 'user-1' };
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('TP-4 useEntitlements', () => {
  it('mengambil sekali dan membagikan hasil ke semua pemakai hook (satu RPC, bukan satu per komponen)', async () => {
    h.getMyEntitlements.mockResolvedValue(umkm());
    const a = renderHook(() => useEntitlements());
    const b = renderHook(() => useEntitlements());
    await waitFor(() => expect(a.result.current.entitlements?.plan_code).toBe('UMKM'));
    await waitFor(() => expect(b.result.current.entitlements?.plan_code).toBe('UMKM'));
    expect(h.getMyEntitlements).toHaveBeenCalledTimes(1);
    expect(a.result.current.loading).toBe(false);
    expect(a.result.current.hiddenFeatures).toEqual(['central_ibt', 'po_flow']);
  });

  it('menandai loading sebelum data tiba', async () => {
    let resolve;
    h.getMyEntitlements.mockReturnValue(new Promise((r) => { resolve = r; }));
    const { result } = renderHook(() => useEntitlements());
    expect(result.current.loading).toBe(true);
    expect(result.current.hiddenFeatures).toEqual([]);
    await act(async () => { resolve(resto()); });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.entitlements.plan_code).toBe('RESTO');
  });

  it('gagal terbuka: RPC gagal menghasilkan entitlements null dan tidak ada menu yang disembunyikan', async () => {
    h.getMyEntitlements.mockRejectedValue(new Error('Gagal memuat paket langganan: jaringan putus'));
    const { result } = renderHook(() => useEntitlements());
    await waitFor(() => expect(result.current.error).toBeTruthy());
    expect(result.current.entitlements).toBeNull();
    expect(result.current.hiddenFeatures).toEqual([]);
    expect(result.current.loading).toBe(false);
  });

  it('penyegaran yang gagal mempertahankan data lama, bukan mengosongkannya', async () => {
    h.getMyEntitlements.mockResolvedValueOnce(umkm());
    const { result } = renderHook(() => useEntitlements());
    await waitFor(() => expect(result.current.entitlements?.plan_code).toBe('UMKM'));
    h.getMyEntitlements.mockRejectedValueOnce(new Error('timeout'));
    await act(async () => { await result.current.refresh(); });
    expect(result.current.entitlements.plan_code).toBe('UMKM');
    expect(result.current.hiddenFeatures).toEqual(['central_ibt', 'po_flow']);
    expect(result.current.error).toBeTruthy();
  });

  it('refresh() memaksa pengambilan baru dan memperbarui angka', async () => {
    h.getMyEntitlements.mockResolvedValueOnce(umkm({ usage: { branches: 1, users: 2, recipes: 40, materials: 120, pos_orders_today: 30 } }));
    const { result } = renderHook(() => useEntitlements());
    await waitFor(() => expect(result.current.entitlements?.usage.users).toBe(2));
    h.getMyEntitlements.mockResolvedValueOnce(umkm({ usage: { branches: 1, users: 3, recipes: 40, materials: 120, pos_orders_today: 30 } }));
    await act(async () => { await result.current.refresh(); });
    expect(result.current.entitlements.usage.users).toBe(3);
    expect(h.getMyEntitlements).toHaveBeenCalledTimes(2);
  });

  it('data segar (kurang dari 5 menit) tidak diambil ulang saat hook dipasang lagi; data basi diambil ulang', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-29T05:00:00Z'));
    h.getMyEntitlements.mockResolvedValue(resto());
    const first = renderHook(() => useEntitlements());
    await waitFor(() => expect(first.result.current.entitlements).toBeTruthy());
    first.unmount();
    vi.setSystemTime(new Date('2026-12-29T05:04:00Z'));
    const second = renderHook(() => useEntitlements());
    await waitFor(() => expect(second.result.current.entitlements).toBeTruthy());
    expect(h.getMyEntitlements).toHaveBeenCalledTimes(1);
    second.unmount();
    vi.setSystemTime(new Date('2026-12-29T05:06:00Z'));
    renderHook(() => useEntitlements());
    await waitFor(() => expect(h.getMyEntitlements).toHaveBeenCalledTimes(2));
  });

  it('pergantian akun tidak membocorkan paket akun sebelumnya', async () => {
    h.getMyEntitlements.mockResolvedValueOnce(umkm());
    const { result, rerender } = renderHook(() => useEntitlements());
    await waitFor(() => expect(result.current.entitlements?.plan_code).toBe('UMKM'));
    let resolve;
    h.getMyEntitlements.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    h.auth.activeUser = { id: 'user-2' };
    rerender();
    expect(result.current.entitlements).toBeNull();
    expect(result.current.hiddenFeatures).toEqual([]);
    await act(async () => { resolve(customGrandfathered()); });
    await waitFor(() => expect(result.current.entitlements?.plan_code).toBe('CUSTOM'));
  });

  it('hasil lambat milik akun lama dibuang bila akun sudah berganti', async () => {
    let resolveOld;
    h.getMyEntitlements.mockReturnValueOnce(new Promise((r) => { resolveOld = r; }));
    const { result, rerender } = renderHook(() => useEntitlements());
    h.getMyEntitlements.mockResolvedValueOnce(resto());
    h.auth.activeUser = { id: 'user-2' };
    rerender();
    await waitFor(() => expect(result.current.entitlements?.plan_code).toBe('RESTO'));
    await act(async () => { resolveOld(umkm()); });
    expect(result.current.entitlements.plan_code).toBe('RESTO');
  });

  it('enabled=false (Superadmin) tidak memanggil RPC dan tidak menyembunyikan menu', async () => {
    const { result } = renderHook(() => useEntitlements({ enabled: false }));
    await act(async () => { await Promise.resolve(); });
    expect(h.getMyEntitlements).not.toHaveBeenCalled();
    expect(result.current.entitlements).toBeNull();
    expect(result.current.hiddenFeatures).toEqual([]);
    expect(result.current.loading).toBe(false);
  });

  it('tanpa sesi (activeUser null) tidak memanggil RPC', async () => {
    h.auth.activeUser = null;
    renderHook(() => useEntitlements());
    await act(async () => { await Promise.resolve(); });
    expect(h.getMyEntitlements).not.toHaveBeenCalled();
  });

  it('hiddenFeatures mengikuti saklar: mati berarti tidak ada yang disembunyikan', async () => {
    h.getMyEntitlements.mockResolvedValue(umkm({ enforcement_enabled: false }));
    const { result } = renderHook(() => useEntitlements());
    await waitFor(() => expect(result.current.entitlements).toBeTruthy());
    expect(result.current.hiddenFeatures).toEqual([]);
  });
});
