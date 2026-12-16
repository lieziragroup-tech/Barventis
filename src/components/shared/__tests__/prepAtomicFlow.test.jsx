// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ZeroWasteSplitAndBarcode from '../ZeroWasteSplitAndBarcode';
import SavedPrepResult from '../SavedPrepResult';

const fixture = vi.hoisted(() => ({
  api: { recordPrepBatch: vi.fn(), getPrepSplitHistory: vi.fn(), createMaterial: vi.fn(), updateMaterial: vi.fn(), todayWIB: vi.fn() },
  toast: { showError: vi.fn(), showSuccess: vi.fn() },
  reload: vi.fn(),
}));
vi.mock('../../../services/api', () => ({ api: fixture.api, todayWIB: () => '2026-10-21' }));
vi.mock('../../../services/modules/stakeholderV4Service', () => ({
  zeroWasteSplitService: { listRecent: async () => [] },
}));
vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ activeUser: { role: 'Head Bar' } }) }));
vi.mock('../../../contexts/ToastContext', () => ({ useToast: () => fixture.toast }));
vi.mock('../../../contexts/DataContext', () => ({
  useData: () => ({
    activeBranchId: 'A',
    refreshData: fixture.reload,
    stock: [
      { id: 1, branch_id: 'A', name: 'Bahan asal QA', unit: 'kg', qty_resto: 7 },
      { id: 2, branch_id: 'A', name: 'Hasil A QA', unit: 'kg' },
      { id: 3, branch_id: 'A', name: 'Hasil B QA', unit: 'gr' },
      { id: 4, branch_id: 'B', name: 'Cabang lain', unit: 'gr' },
    ],
  }),
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it('retries an uncertain submission with one stable key and reloads confirmed split history', async () => {
  const confirmed = {
    success: true,
    duplicate: true,
    batch_id: 52,
    batch_number: 'QA-SPLIT-52',
    source_stock_qty: 1,
    source_stock_unit: 'kg',
    yield_pct: 100,
    outputs: [
      { material_id: 2, material_name: 'Hasil A QA', stock_qty: 0.5, stock_unit: 'kg', unit_cost: 80 },
      { material_id: 3, material_name: 'Hasil B QA', stock_qty: 500, stock_unit: 'gr', unit_cost: 0.08 },
    ],
    residue_qty: 0,
    residue_unit: 'kg',
  };
  fixture.api.getPrepSplitHistory
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{
      id: 52, batch_number: confirmed.batch_number, prep_data: {
        kind: 'SPLIT', date: '2026-10-21', actor_name: 'Petugas QA', material_name: 'Bahan asal QA',
        request_payload: { source_qty: 1, source_unit: 'kg', outputs: [{ material_id: 2, qty: 500, unit: 'gr' }] },
        result: confirmed,
      },
    }]);
  fixture.api.recordPrepBatch.mockRejectedValueOnce(new Error('Respons belum pasti')).mockResolvedValueOnce(confirmed);
  render(<ZeroWasteSplitAndBarcode />);

  const change = (name, value) => fireEvent.change(screen.getByLabelText(name, { exact: true }), { target: { value } });
  expect(screen.queryByText('Cabang lain')).toBeNull();
  change('Bahan asal', '1');
  change('Jumlah keluar', '1');
  change('Bahan hasil 1', '2');
  change('Jumlah hasil 1', '500');
  change('Satuan hasil 1', 'gr');
  change('Bahan hasil 2', '3');
  change('Jumlah hasil 2', '500');

  const save = screen.getByRole('button', { name: 'Simpan Split Bahan' });
  fireEvent.click(save);
  await waitFor(() => expect(fixture.toast.showError).toHaveBeenCalledWith('Respons belum pasti'));
  expect(screen.getByLabelText('Jumlah hasil 1').value).toBe('500');
  expect(fixture.api.createMaterial).not.toHaveBeenCalled();
  expect(fixture.api.updateMaterial).not.toHaveBeenCalled();
  fireEvent.click(save);
  expect(await screen.findByRole('heading', { name: 'Batch QA-SPLIT-52 tersimpan' })).toBeTruthy();
  expect(await screen.findByText(/Petugas QA/)).toBeTruthy();
  expect(fixture.api.getPrepSplitHistory.mock.calls.flat()).toEqual(['A', 'A']);
  const [first, retry] = fixture.api.recordPrepBatch.mock.calls.map(([request]) => request);
  expect(retry).toEqual(first);
  expect(first.requestKey).toBeTruthy();
  expect(first.payload.outputs.map(output => [output.material_id, output.qty, output.unit])).toEqual([[2, 500, 'gr'], [3, 500, 'gr']]);
  expect(screen.getByText(/stok masuk 0,5 kg · HPP Rp 80/)).toBeTruthy();
});

it('shows the exact server posting in the saved receipt without rendering a mixed-unit yield or hidden HPP', () => {
  render(<SavedPrepResult
    payload={{ source_qty: 1000, source_unit: 'gr', residue_unit: 'gr', outputs: [{ material_id: 3, qty: 400, unit: 'ml' }] }}
    result={{
      batch_number: 'QA-PERAS', source_stock_qty: 1, source_stock_unit: 'kg', yield_pct: null,
      residue_qty: 40, residue_unit: 'gr',
      outputs: [{ material_id: 3, material_name: 'Sari QA', stock_qty: '0.4', stock_unit: 'L', unit_cost: 3000 }],
    }}
  />);
  expect(screen.getByText(/1000 gr|1.000 gr/)).toBeTruthy();
  expect(screen.getByText(/400 ml · stok masuk 0,4 L/)).toBeTruthy();
  expect(screen.getByText('Rendemen tidak tersedia untuk ukuran ini.')).toBeTruthy();
  expect(screen.queryByText(/HPP Rp/)).toBeNull();
});
