// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import HeadBarDashboard from '../HeadBarDashboard';
import OwnerExecutiveDashboard from '../OwnerExecutiveDashboard';
import { beritaAcaraService, costControlAdjustmentService } from '../../../services/modules/stakeholderV4Service';
import { api } from '../../../services/api';
import { useAuth } from '../../../contexts/AuthContext';
import { useData } from '../../../contexts/DataContext';
import Dashboard from '../../../pages/shared/Dashboard';

vi.mock('../../../services/modules/stakeholderV4Service', () => ({
  beritaAcaraService: { listByPeriod: vi.fn() },
  costControlAdjustmentService: { listByPeriod: vi.fn() },
}));
vi.mock('../../../services/api', () => ({
  api: {
    getInvoices: vi.fn(), getTransactions: vi.fn(), getInterBranchShipments: vi.fn(),
    getOwnerDashboardFinance: vi.fn(),
  },
}));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../../contexts/DataContext', () => ({ useData: vi.fn() }));

const branch = { id: 'resto-kasuna', name: 'Kasuna' };
const ownerProps = {
  activeBranch: branch,
  period: '2026-10',
  periodOptions: [{ value: '2026-10', label: 'Oktober 2026' }],
  branchScope: 'ACTIVE',
};

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it('keeps Head Bar quantities with their units and only the actions that are used daily', () => {
  const navigate = vi.fn();
  const material = { id: 1, name: 'Kopi', qty_resto: 0.0001, min_stock: 2, unit: 'pck' };

  render(<HeadBarDashboard
    branchLowStockItems={[material]}
    incomingTransfers={[{ id: 2 }]} navigate={navigate}
    branchPos={[{ id: 3, invoice_no: 'PO-QA-03', supplier: 'Supplier', total: 500000, status: 'PENDING', items: [{}] }]}
  />);

  expect(screen.getByRole('heading', { name: '1 bahan hampir habis' })).toBeTruthy();
  const stock = screen.getByRole('region', { name: 'Tabel bahan yang perlu dipesan' });
  expect(within(stock).getByText('0,0001 pck')).toBeTruthy();
  expect(within(stock).getByText('2 pck')).toBeTruthy();
  expect(screen.getByText('PO-QA-03')).toBeTruthy();
  expect(screen.queryByText(/Rp|500.000/)).toBeNull();
  // Sudah ada di menu, jadi tidak diulang di Beranda.
  expect(screen.queryByRole('button', { name: /Berita Acara|Opname Gelas|Cutting/ })).toBeNull();
  expect(screen.queryByText(/Total SKU|Bahan aktif/)).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Isi Stok Harian' }));
  fireEvent.click(screen.getByRole('button', { name: 'Minta Barang' }));
  fireEvent.click(screen.getByRole('button', { name: /Kiriman di jalan/ }));
  fireEvent.click(screen.getByRole('button', { name: /Pesanan berjalan/ }));
  expect(navigate.mock.calls.flat()).toEqual([
    '/dashboard/daily-inventory', '/dashboard/transfer', '/dashboard/transfer', '/dashboard/procurement?tab=invoicing',
  ]);
});

it('shows loading for Head Bar before deciding whether there is anything to do', () => {
  render(<HeadBarDashboard branchLowStockItems={[]}
    branchPos={[]} incomingTransfers={[]} loadingStock loadingRoleData navigate={vi.fn()} />);

  expect(screen.getAllByRole('status')).toHaveLength(2);
  expect(screen.queryByRole('heading', { name: 'Stok bahan aman' })).toBeNull();
});

it('keeps an idle Head Bar screen short: no empty tables or panels', () => {
  render(<HeadBarDashboard branchLowStockItems={[]}
    branchPos={[]} incomingTransfers={[]} navigate={vi.fn()} />);

  expect(screen.getByRole('heading', { name: 'Stok bahan aman' })).toBeTruthy();
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.queryByRole('heading', { name: /Perlu dipesan|Pesanan barang/ })).toBeNull();
});

it('fails closed for cross-branch materials, invoices and shipments on the Head Bar dashboard route', async () => {
  useAuth.mockReturnValue({ activeUser: { role: 'Head Bar', branch_id: branch.id } });
  useData.mockReturnValue({
    stock: [
      { id: 1, name: 'Kopi Kasuna', branch_id: branch.id, qty_resto: 1, min_stock: 2, unit: 'pck' },
      { id: 2, name: 'Kopi BSD', branch_id: 'resto-bsd', qty_resto: 1, min_stock: 2, unit: 'pck' },
    ],
    activeBranch: branch, branches: [branch],
  });
  api.getTransactions.mockResolvedValue([]);
  api.getInvoices.mockResolvedValue([
    { id: 1, invoice_no: 'PO-KASUNA-01', branch_id: branch.id, location: 'RESTO', status: 'DRAFT' },
    { id: 2, invoice_no: 'PO-BSD-01', branch_id: 'resto-bsd', location: 'RESTO', status: 'DRAFT' },
  ]);
  api.getInterBranchShipments.mockResolvedValue([
    { id: 1, to_branch_id: branch.id, status: 'DISPATCHED' },
    { id: 2, to_branch_id: 'resto-bsd', status: 'DISPATCHED' },
  ]);

  const { rerender } = render(<MemoryRouter><Dashboard /></MemoryRouter>);

  expect(await screen.findByText('PO-KASUNA-01')).toBeTruthy();
  expect(screen.getByText('Kopi Kasuna')).toBeTruthy();
  expect(screen.queryByText('PO-BSD-01')).toBeNull();
  expect(screen.queryByText('Kopi BSD')).toBeNull();
  expect(within(screen.getByRole('button', { name: /Kiriman di jalan/ })).getByText('1')).toBeTruthy();

  useAuth.mockReturnValue({ activeUser: { role: 'Head Bar', branch_id: null } });
  rerender(<MemoryRouter><Dashboard /></MemoryRouter>);
  expect(screen.getByRole('heading', { name: 'Cabang belum ditetapkan' })).toBeTruthy();
  expect(screen.queryByText('Kopi Kasuna')).toBeNull();
});

it('answers the Owner first with the result and the one thing waiting for them', async () => {
  beritaAcaraService.listByPeriod.mockResolvedValue([{ status: 'PENDING' }]);
  costControlAdjustmentService.listByPeriod.mockResolvedValue([{ id: 1, type: 'VARIANCE_NOTE', title: 'Selisih Kopi' }]);
  const onNavigate = vi.fn();
  const setBranchScope = vi.fn();
  const onSwitchBranch = vi.fn();

  render(<OwnerExecutiveDashboard {...ownerProps} canSwitchBranch
    branches={[branch, { id: 'resto-bsd', name: 'BSD' }]} revenueEsb={20000} actualExpense={23000} wasteLoss={1000}
    theoreticalCogs={21000} onNavigate={onNavigate} setBranchScope={setBranchScope} onSwitchBranch={onSwitchBranch} />);

  expect(screen.getByRole('combobox', { name: 'Periode' }).value).toBe('2026-10');
  expect(screen.getByRole('heading', { name: 'Perkiraan rugi Rp 4.000' })).toBeTruthy();
  expect(screen.getByText('Lebih boros dari hitungan resep')).toBeTruthy();
  expect(await screen.findByText('Selisih Kopi')).toBeTruthy();
  expect(beritaAcaraService.listByPeriod).toHaveBeenCalledWith('2026-10', branch.id);
  expect(costControlAdjustmentService.listByPeriod).toHaveBeenCalledWith('2026-10', branch.id);
  fireEvent.change(screen.getByRole('combobox', { name: 'Cabang' }), { target: { value: 'ALL' } });
  expect(setBranchScope).toHaveBeenLastCalledWith('ALL');
  expect(onSwitchBranch).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('combobox', { name: 'Cabang' }), { target: { value: 'resto-bsd' } });
  expect(setBranchScope).toHaveBeenLastCalledWith('ACTIVE');
  expect(onSwitchBranch).toHaveBeenLastCalledWith('resto-bsd');
  fireEvent.click(screen.getByRole('button', { name: 'Periksa Berita Acara (1)' }));
  fireEvent.click(screen.getByRole('button', { name: 'Lihat rincian biaya' }));
  expect(onNavigate.mock.calls.flat()).toEqual(['/dashboard/excel-berita-acara', '/dashboard/cost-report']);
  // Kelola Akun sudah ada di menu.
  expect(screen.queryByRole('button', { name: 'Kelola Akun' })).toBeNull();
});

it('does not call it a loss while there is no sales data, and hides empty Owner boxes', async () => {
  beritaAcaraService.listByPeriod.mockResolvedValue([]);
  costControlAdjustmentService.listByPeriod.mockResolvedValue([]);
  render(<OwnerExecutiveDashboard {...ownerProps} revenueEsb={0} actualExpense={44000} theoreticalCogs={0} onNavigate={vi.fn()} />);
  await act(async () => {});

  expect(screen.getByRole('heading', { name: 'Belum ada data penjualan' })).toBeTruthy();
  expect(screen.queryByText(/rugi Rp|Lebih boros/)).toBeNull();
  expect(screen.getByText('Menunggu data penjualan')).toBeTruthy();
  expect(screen.queryByRole('heading', { name: /Catatan dari Head Bar|Berita Acara/ })).toBeNull();
  expect(screen.queryByRole('button', { name: /Periksa Berita Acara/ })).toBeNull();
});

it('drops stale Owner documents when the branch changes and says when loading failed', async () => {
  let resolvePrevious;
  beritaAcaraService.listByPeriod
    .mockReturnValueOnce(new Promise((resolve) => { resolvePrevious = resolve; }))
    .mockRejectedValueOnce(new Error('Network unavailable'));
  costControlAdjustmentService.listByPeriod.mockResolvedValue([]);
  const { rerender } = render(<OwnerExecutiveDashboard {...ownerProps} />);
  rerender(<OwnerExecutiveDashboard {...ownerProps} activeBranch={{ id: 'resto-bsd', name: 'BSD' }} />);

  expect((await screen.findByRole('alert')).textContent).toBe('Berita Acara dan catatan gagal dimuat.');
  await act(async () => resolvePrevious([{ status: 'PENDING' }]));
  expect(screen.queryByRole('button', { name: /Periksa Berita Acara/ })).toBeNull();
});

it('uses finance for the selected all-branch period and keeps unavailable theory distinct from zero', async () => {
  const otherBranch = { id: 'resto-bsd', name: 'BSD' };
  useAuth.mockReturnValue({ activeUser: { role: 'Owner', tenant_id: 'test-tenant', branch_id: branch.id } });
  useData.mockReturnValue({ stock: [], activeBranch: branch, branches: [branch, otherBranch], canSwitchBranch: true });
  beritaAcaraService.listByPeriod.mockResolvedValue([]);
  costControlAdjustmentService.listByPeriod.mockResolvedValue([]);
  api.getTransactions.mockImplementation(async period => [
    { type: 'POS_SALE', date: `${period}-01`, amount: 150 },
    { type: 'OUT', date: `${period}-01`, amount: 60 },
    { type: 'POS_DEDUCTION', date: `${period}-01`, amount: 100 },
  ]);
  let completeFirstPeriod;
  api.getOwnerDashboardFinance
    .mockImplementationOnce(() => new Promise(resolve => { completeFirstPeriod = resolve; }))
    .mockResolvedValueOnce({ revenue: '400', actual_expense: '150', waste_loss: '10', theoretical_cogs: '130' })
    .mockResolvedValueOnce({ revenue: '500', actual_expense: '200', waste_loss: '0', theoretical_cogs: null })
    .mockRejectedValueOnce(new Error('Finance RPC unavailable'));

  render(<MemoryRouter><Dashboard /></MemoryRouter>);
  const kpis = screen.getByRole('region', { name: 'Ringkasan keuangan Owner' });
  await within(kpis).findByText('Rp 150');
  expect(within(kpis).getByText('Rp 60')).toBeTruthy();
  expect(within(kpis).getByRole('heading', { name: 'Perkiraan untung Rp 90' })).toBeTruthy();
  expect(within(kpis).getByText('-Rp 40')).toBeTruthy();
  expect(api.getOwnerDashboardFinance).not.toHaveBeenCalled();

  fireEvent.change(screen.getByRole('combobox', { name: 'Cabang' }), { target: { value: 'ALL' } });
  expect(within(kpis).queryByText('Rp 150')).toBeNull();
  expect(within(kpis).getAllByText('Memuat…')).toHaveLength(3);
  const periodInput = screen.getByRole('combobox', { name: 'Periode' });
  const [firstPeriod, secondPeriod, missingTheoryPeriod, failedPeriod] = [...periodInput.options].map(option => option.value);

  fireEvent.change(periodInput, { target: { value: secondPeriod } });
  await within(kpis).findByText('Rp 400');
  expect(within(kpis).getByText('Rp 160')).toBeTruthy();
  expect(within(kpis).getByRole('heading', { name: 'Perkiraan untung Rp 240' })).toBeTruthy();
  expect(within(kpis).getByText('Rp 30')).toBeTruthy();
  await act(async () => completeFirstPeriod({ revenue: 900, actual_expense: 30, waste_loss: 0, theoretical_cogs: 2 }));
  expect(within(kpis).queryByText('Rp 900')).toBeNull();

  fireEvent.change(periodInput, { target: { value: missingTheoryPeriod } });
  await within(kpis).findByText('Tidak tersedia');
  expect(within(kpis).getByText('Rp 200')).toBeTruthy();
  expect(within(kpis).getByText('Belum ada hitungan resep')).toBeTruthy();

  fireEvent.change(periodInput, { target: { value: failedPeriod } });
  expect((await screen.findByRole('alert')).textContent).toBe('Ringkasan keuangan Semua Cabang gagal dimuat.');
  expect(within(kpis).getAllByText('Tidak tersedia')).toHaveLength(3);
  expect(api.getOwnerDashboardFinance.mock.calls.flat()).toEqual([firstPeriod, secondPeriod, missingTheoryPeriod, failedPeriod]);
});
