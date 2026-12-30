// @vitest-environment jsdom
// Stok awal yang tidak berasal dari hitungan fisik harus terbaca sebagai perkiraan di layar dan ekspor.
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CostControl from '../CostControl';

const state = vi.hoisted(() => ({ metrics: {}, exported: null }));
vi.mock('../../../services/api', () => ({
  api: {
    getCostControlReport: async () => ({ transactions: [], detailed_opname_items: [], metrics: state.metrics }),
    getMultiBranchSummary: async () => [],
  },
}));
vi.mock('../../../services/export/exportAudit', () => ({
  exportWithAudit: async (payload) => { state.exported = payload; },
}));
vi.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({ profile: { role: 'Admin / Owner' }, activeUser: { role: 'Admin / Owner' } }),
}));
vi.mock('../../../contexts/DataContext', () => ({
  useData: () => ({ branches: [], activeBranch: { id: 'b1' }, canSwitchBranch: false, switchBranch: () => {} }),
}));
vi.mock('../../../contexts/ToastContext', () => ({ useToast: () => ({ showError: () => {} }) }));
vi.mock('../../../services/modules/stakeholderV4Service', () => ({
  costControlAdjustmentService: { listByPeriod: async () => [], create: async () => null, remove: async () => {} },
}));
vi.mock('../../../components/shared/VarianceNotesPanel', () => ({ default: () => null }));

const base = {
  opening_stock: 26720974, closing_stock: 23492769, purchases: 33457978, total_cogs: 36686183,
  actual_daily_usage_cost: 36593453, reconciliation_difference_after_usage_and_waste: 0, closed_eod_sessions: 1,
  opening_stock_estimated: false, opening_stock_backcalculated: false, closing_stock_estimated: false,
};
const show = async (metrics) => {
  state.metrics = { ...base, ...metrics };
  state.exported = null;
  render(<MemoryRouter><CostControl /></MemoryRouter>);
  await screen.findByText('Rumus HPP:');
};
const text = () => document.body.textContent;

afterEach(() => { cleanup(); localStorage.clear(); });

it('menjelaskan stok awal hasil hitung mundur dan tidak menampilkan selisih nol sebagai bukti', async () => {
  await show({ opening_stock_estimated: true, opening_stock_backcalculated: true });

  const note = screen.getByTestId('opening-estimate-note');
  expect(note.textContent).toContain('dihitung mundur');
  expect(note.textContent).toContain('stok opname');
  expect(screen.getByTestId('hpp-formula').textContent).toMatch(/Stok Awal Rp\s?26\.720\.974 \(perkiraan\)/);
  expect(text()).toContain('Selisih rekonsiliasi stok: belum bisa dinilai');
  // Kartu HPP, rasio biaya, dan dua kartu komparasi ikut ditandai.
  expect(screen.getAllByTestId('estimate-tag')).toHaveLength(4);
  expect(text()).not.toContain('Selisih dgn Input Harian');
});

it('hanya menandai harga bila stok awal dihitung fisik tetapi harganya diperkirakan', async () => {
  await show({ opening_stock_estimated: true });

  expect(screen.getByTestId('opening-estimate-note').textContent).toContain('harga');
  expect(text()).not.toContain('dihitung mundur');
  expect(text()).not.toContain('belum bisa dinilai');
  expect(text()).toContain('Selisih dgn Input Harian');
});

it('menandai Stok Akhir bila nilainya diperkirakan', async () => {
  await show({ closing_stock_estimated: true });

  expect(screen.getByTestId('hpp-formula').textContent).toMatch(/Stok Akhir Rp\s?23\.492\.769 \(perkiraan\)/);
});

it('tanpa perkiraan, tidak ada tanda dan selisih tetap ditampilkan', async () => {
  await show({});

  expect(screen.queryByTestId('opening-estimate-note')).toBeNull();
  expect(screen.queryAllByTestId('estimate-tag')).toHaveLength(0);
  expect(text()).not.toContain('(perkiraan)');
  expect(text()).toMatch(/Selisih rekonsiliasi stok: Rp\s?0/);
});

it('ringkasan ekspor membawa tanda yang sama', async () => {
  await show({ opening_stock_estimated: true, opening_stock_backcalculated: true });
  fireEvent.click(screen.getByText('Ekspor Laporan'));
  fireEvent.click(screen.getAllByText(/Excel/i)[0]);

  await waitFor(() => expect(state.exported).not.toBeNull());
  const rows = state.exported.sheets[0].rows;
  expect(rows.map(r => r.Item)).toContain('Total Stock Awal (Opening, perkiraan: dihitung mundur)');
  expect(rows.find(r => r.Item === 'Sisa Selisih Setelah Pemakaian Harian dan Waste').Value).toBe('Belum bisa dinilai');
});
