// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import CostControlDualComparison from '../CostControlDualComparison';
import { costControlAdjustmentService } from '../../../services/modules/stakeholderV4Service';

const { showError } = vi.hoisted(() => ({ showError: vi.fn() }));
vi.mock('../../../contexts/ToastContext', () => ({ useToast: () => ({ showError }) }));
vi.mock('../../../services/modules/stakeholderV4Service', () => ({
  costControlAdjustmentService: { listByPeriod: vi.fn(), remove: vi.fn() },
}));

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.resetAllMocks();
});

it('keeps daily usage at zero when the stock count reports positive usage', async () => {
  costControlAdjustmentService.listByPeriod.mockResolvedValue([]);
  await act(async () => {
    render(<CostControlDualComparison actualDailyUsageCost={0} pemakaianByStokan={100000} totalSalesBeverage={200000} />);
  });
  expect(screen.getByText('Rasio terhadap Subtotal POS: 0.00%')).toBeTruthy();
  expect(screen.getByText('Rasio Kotor (Sebelum Dikurangi Buffet/Comp): 50.00%')).toBeTruthy();
});

it('keeps the server adjustment visible if the delete fails', async () => {
  costControlAdjustmentService.listByPeriod.mockResolvedValue([
    { id: 42, type: 'BUFFET', title: 'Fixture buffet QA', date: '2026-12-14', pax_or_qty: 1, estimated_cost: 5000 },
  ]);
  costControlAdjustmentService.remove.mockRejectedValue(new Error('Fixture database unavailable'));
  render(<CostControlDualComparison canEdit />);
  const row = await screen.findByRole('row', { name: /Fixture buffet QA/ });
  fireEvent.click(within(row).getByRole('button', { name: 'Hapus penyesuaian Fixture buffet QA' }));
  await waitFor(() => expect(showError).toHaveBeenCalledTimes(1));
  expect(screen.getByRole('row', { name: /Fixture buffet QA/ })).toBeTruthy();
});
