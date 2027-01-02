// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import StockOpname from '../StockOpname';
import DailyInventory from '../DailyInventory';
import { api } from '../../../services/api';
import { isOverReceived } from '../../../services/transferItemLabel';
import { getLocalDateISO } from '../../../services/dailyInventoryMath';

const mocks = vi.hoisted(() => ({ complete: vi.fn(), confirm: vi.fn() }));
const stock = [
  { id: 1, name: 'Susu', category: 'Dairy', unit: 'pck', qty_resto: 5, qty_central: 0, price: 1000 },
  { id: 2, name: 'Kopi', category: 'Coffee', unit: 'kg', qty_resto: 3, qty_central: 0, price: 1000 },
];

vi.mock('canvas-confetti', () => ({ default: vi.fn() }));
vi.mock('../../../utils/confirmDialog', () => ({ confirmAction: mocks.confirm }));
vi.mock('../../../components/BulkImport', () => ({ default: () => null }));
vi.mock('../../../components/shared/PhotoUploaderModal', () => ({ default: () => null }));
vi.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({ activeUser: { id: 'operator-a', tenant_id: 'tenant-a', role: 'Bar' } }),
}));
vi.mock('../../../contexts/DataContext', () => ({
  useData: () => ({ activeBranchId: 'branch-a', currentTenant: null, stock, showToast: vi.fn(), handleCompleteOpname: mocks.complete, unitConversionMap: new Map() }),
}));
vi.mock('../../../services/api', () => ({ api: { getDailyInventoryEodData: vi.fn(), saveDailyInventory: vi.fn() } }));
vi.mock('../../../services/locationService', () => ({
  locationService: { getRoleConfigForUser: () => null, getLocations: () => [{ code: 'RESTO', name: 'Resto' }], subscribe: () => () => {} },
}));

beforeEach(() => {
  const ctx = { lineTo: vi.fn(), stroke: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), clearRect: vi.fn() };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,ttd');
});
afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); vi.resetAllMocks(); });

const startCount = async () => {
  const page = render(<StockOpname />);
  fireEvent.click(screen.getByRole('button', { name: /Mulai Opname/ }));
  await screen.findByText('Susu');
  return page;
};
const sign = (page) => {
  const canvas = page.container.querySelector('canvas');
  fireEvent.mouseDown(canvas, { clientX: 5, clientY: 5 });
  fireEvent.mouseMove(canvas, { clientX: 40, clientY: 30 });
  fireEvent.mouseUp(canvas);
};

it('hitung stok tidak bisa dilanjutkan sebelum ada bahan yang dihitung', async () => {
  await startCount();
  expect(screen.getByText('0 dari 2 bahan dihitung')).toBeTruthy();
  expect(screen.getByRole('button', { name: /Tinjau Selisih/ }).disabled).toBe(true);
});

it('hitung stok wajib ditandatangani dan meminta konfirmasi untuk bahan yang belum dihitung', async () => {
  const page = await startCount();
  fireEvent.change(page.container.querySelectorAll('tbody input[type=number]')[0], { target: { value: '3' } });
  fireEvent.click(screen.getByRole('button', { name: /Tinjau Selisih/ }));
  expect(screen.getByText('1 bahan belum dihitung dan akan dianggap sama dengan stok sistem.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Tanda Tangan/ }));

  const save = () => screen.getByRole('button', { name: /Setujui & Simpan/ });
  expect(save().disabled).toBe(true);
  sign(page);
  expect(save().disabled).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Hapus TTD' }));
  expect(save().disabled).toBe(true);

  sign(page);
  mocks.confirm.mockResolvedValueOnce(false);
  fireEvent.click(save());
  await waitFor(() => expect(mocks.confirm).toHaveBeenCalledTimes(1));
  expect(mocks.complete).not.toHaveBeenCalled();

  mocks.confirm.mockResolvedValueOnce(true);
  fireEvent.click(save());
  await waitFor(() => expect(mocks.complete).toHaveBeenCalledTimes(1));
});

it('stok harian menolak tanggal setelah hari ini', async () => {
  api.getDailyInventoryEodData.mockResolvedValue({ items: [stock[0]], inventory: {}, isLocked: false });
  render(<DailyInventory />);
  await screen.findByText('Susu');
  const input = screen.getByLabelText('Tanggal stok harian');
  expect(input.max).toBe(getLocalDateISO());
  fireEvent.change(input, { target: { value: '2099-01-01' } });
  await screen.findByText('Tanggal tidak boleh melewati hari ini.');
  expect(input.value).toBe(getLocalDateISO());
  expect(api.getDailyInventoryEodData).not.toHaveBeenCalledWith('2099-01-01', expect.anything(), expect.anything());
});

it('jumlah diterima tidak boleh lebih dari kiriman, kurang tetap boleh', () => {
  expect(isOverReceived('50', 5)).toBe(true);
  expect(isOverReceived('5', 5)).toBe(false);
  expect(isOverReceived('4.5', 5)).toBe(false);
  expect(isOverReceived(0.1 + 0.2, 0.3)).toBe(false);
});
