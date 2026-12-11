// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import DailyInventory from '../DailyInventory';
import { api } from '../../../services/api';

vi.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({ activeUser: { id: 'operator-a', tenant_id: 'tenant-a', role: 'Bar' } }),
}));
vi.mock('../../../contexts/DataContext', () => ({ useData: () => ({ activeBranchId: 'branch-a' }) }));
vi.mock('../../../services/api', () => ({
  api: { getDailyInventoryEodData: vi.fn(), saveDailyInventory: vi.fn() },
}));
vi.mock('../../../services/locationService', () => ({
  locationService: { getRoleConfigForUser: () => null },
}));
vi.mock('../../../components/shared/PhotoUploaderModal', () => ({ default: () => null }));

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.resetAllMocks();
});

it('TC-INV-029 shows the closing error and restores the editable draft after reload', async () => {
  const item = { id: 1, name: 'Gelas uji', category: 'Packaging', unit: 'pcs', qty_resto: 10 };
  api.getDailyInventoryEodData.mockResolvedValue({
    items: [item],
    inventory: { 1: { stok_awal: 10, qty_out: 1, out_unit: 'pcs', out_confirmed: true } },
    isLocked: false,
  });
  api.saveDailyInventory.mockRejectedValue(new Error('Stok gagal diperbarui'));

  const page = render(<DailyInventory />);
  await screen.findByText('Gelas uji');
  const out = screen.getByDisplayValue('1');
  fireEvent.change(out, { target: { value: '2' } });
  fireEvent.click(screen.getAllByRole('button', { name: 'Kunci EOD' })[0]);
  const preview = screen.getByRole('dialog', { name: 'Preview Closing EOD' });
  fireEvent.click(within(preview).getByRole('button', { name: 'Kunci EOD' }));

  await screen.findByText('Gagal closing EOD: Stok gagal diperbarui');
  expect(api.saveDailyInventory).toHaveBeenCalledExactlyOnceWith(
    expect.any(String),
    [expect.objectContaining({ material_id: 1, out_qty: 2 })],
    true, 'operator-a', 'RESTO', 'branch-a',
  );
  expect(screen.queryByText(/Closing EOD berhasil|EOD Terkunci/)).toBeNull();
  expect(screen.getByDisplayValue('2').disabled).toBe(false);

  page.unmount();
  render(<DailyInventory />);
  await waitFor(() => expect(screen.getByDisplayValue('2').disabled).toBe(false));
  expect(api.getDailyInventoryEodData).toHaveBeenLastCalledWith(expect.any(String), 'RESTO', 'branch-a');
});
