// @vitest-environment jsdom
// Berkas unduhan tidak boleh memuat harga yang disembunyikan di layar untuk peran itu.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Invoicing from '../Invoicing';
import DailyInventory from '../DailyInventory';
import UsageRecap from '../UsageRecap';
import { todayWIB } from '../../../services/api';
import { exportToExcel } from '../../../services/export/excelExporter';
import { exportToPDF } from '../../../services/export/pdfExporter';
import { createCappedSupabase } from '../../../services/__tests__/helpers/cappedSupabase';

const db = vi.hoisted(() => ({ client: null, role: 'Bar' }));
vi.mock('../../../lib/supabase', () => ({
  supabase: {
    from: (...args) => db.client.from(...args),
    unscopedFrom: (...args) => db.client.unscopedFrom(...args),
    rpc: (...args) => db.client.rpc(...args),
    get auth() { return db.client.auth; },
    get storage() { return db.client.storage; },
  },
  isAdminRole: (role) => role === 'Admin / Owner',
}));
vi.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({ activeUser: { id: 'user-1', tenant_id: 'tenant-1', branch_id: 'b1', role: db.role, name: 'Pengguna' }, tenantName: 'Resto Contoh' }),
}));
vi.mock('../../../contexts/DataContext', () => ({
  useData: () => ({ activeBranchId: 'b1', stock: [], branches: [] }),
}));
vi.mock('../../../contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => {} }) }));
vi.mock('../../../services/export/excelExporter', () => ({ exportToExcel: vi.fn() }));
vi.mock('../../../services/export/pdfExporter', () => ({ exportToPDF: vi.fn() }));

const own = { tenant_id: 'tenant-1', branch_id: 'b1' };
const susu = { id: 1, ...own, name: 'Susu UHT', unit: 'l', category: 'BAR', price: 123457, new_price: 123457, qty_resto: 8, is_active: true };

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
  HTMLDialogElement.prototype.close = function close() { this.open = false; };
});

const useRole = (role) => {
  db.role = role;
  const date = todayWIB();
  db.client = createCappedSupabase({
    tables: {
      users: [{ id: 'user-1', ...own, role }],
      materials: [susu],
      invoices: [{
        id: 1, ...own, invoice_no: 'PO-1', supplier: 'CV Contoh', status: 'SENT', workflow_status: 'ON_CHECKED', location: 'RESTO',
        date, total: 987653, notes: '', created_at: `${date}T01:00:00Z`,
        invoice_items: [{ id: 1, material_id: 1, qty: 3, ordered_qty: 5, unit_price: 111113, materials: susu }],
      }],
      daily_inventories: [{ id: 1, ...own, location: 'RESTO', status: 'closed', date }],
      daily_inventory_items: [{ id: 1, ...own, inventory_id: 1, material_id: 1, out_qty: 2, in_qty: 0, waste_qty: 1 }],
    },
  });
};

afterEach(() => { cleanup(); localStorage.clear(); vi.mocked(exportToExcel).mockReset(); vi.mocked(exportToPDF).mockReset(); });

const download = async (format) => {
  fireEvent.click(screen.getByRole('button', { name: /^Export$/ }));
  fireEvent.click(screen.getByRole('menuitem', { name: format === 'excel' ? /Excel \(\.xlsx\)/ : /PDF Document/ }));
  const exporter = vi.mocked(format === 'excel' ? exportToExcel : exportToPDF);
  await waitFor(() => expect(exporter).toHaveBeenCalled());
  return exporter.mock.calls[0][0];
};

const openPoList = async () => {
  render(<MemoryRouter><Invoicing /></MemoryRouter>);
  await screen.findByText('PO-1');
};

describe('Export daftar PO', () => {
  it('Bar: Excel tanpa total dan tanpa harga satuan', async () => {
    useRole('Bar');
    await openPoList();
    const [row] = (await download('excel')).sheets[0].rows;
    expect(Object.keys(row)).not.toContain('TOTAL NILAI (RP)');
    expect(row['RINCIAN ITEM']).toBe('Susu UHT (3 l, dipesan 5)');
  });

  it('Bar: PDF tanpa kolom total', async () => {
    useRole('Bar');
    await openPoList();
    const { columns, rows } = await download('pdf');
    expect(columns.map((c) => c.key)).not.toContain('total');
    expect(JSON.stringify(rows)).not.toContain('987.653');
  });

  it('Head Bar: Excel tetap memuat total dan harga satuan', async () => {
    useRole('Head Bar');
    await openPoList();
    const [row] = (await download('excel')).sheets[0].rows;
    expect(row['TOTAL NILAI (RP)']).toBe(987653);
    expect(row['RINCIAN ITEM']).toBe('Susu UHT (3 l @ Rp 111.113, dipesan 5)');
  });

  it('Head Bar: PDF tetap memuat kolom total', async () => {
    useRole('Head Bar');
    await openPoList();
    const { columns, rows } = await download('pdf');
    expect(columns.map((c) => c.key)).toContain('total');
    expect(rows[0].total).toBe('Rp 987.653');
  });
});

describe('Export Stok Harian', () => {
  const openDaily = async () => {
    render(<DailyInventory />);
    await screen.findByText('Susu UHT');
  };

  it('Bar: Excel tanpa harga satuan, nilai pemakaian tetap ada seperti di layar', async () => {
    useRole('Bar');
    await openDaily();
    const [row] = (await download('excel')).sheets[0].rows;
    expect(Object.keys(row)).not.toContain('HARGA SATUAN (RP)');
    expect(Object.keys(row)).toContain('NILAI PEMAKAIAN (RP)');
  });

  it('Head Bar: Excel tetap memuat harga satuan', async () => {
    useRole('Head Bar');
    await openDaily();
    const [row] = (await download('excel')).sheets[0].rows;
    expect(row['HARGA SATUAN (RP)']).toBe(123457);
  });
});

describe('Export Rekap Pemakaian', () => {
  const openRecap = async () => {
    render(<UsageRecap />);
    await screen.findByText('TOTAL (1 bahan)');
    fireEvent.click(screen.getByRole('button', { name: /^Export$/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Excel \(\.xlsx\)/ }));
  };

  it('menghasilkan berkas berisi baris rekap', async () => {
    useRole('Bar');
    await openRecap();
    await waitFor(() => expect(exportToExcel).toHaveBeenCalled());
    const [row] = vi.mocked(exportToExcel).mock.calls[0][0].sheets[0].rows;
    expect([row.Bahan, row['Total Terpakai'], row['Harga Satuan']]).toEqual(['Susu UHT', 3, 123457]);
  });

  it('bila gagal, pengguna diberi tahu', async () => {
    useRole('Bar');
    vi.mocked(exportToExcel).mockRejectedValue(new Error('disk penuh'));
    const messages = [];
    const listen = (event) => messages.push(event.detail.message);
    window.addEventListener('barventis:toast', listen);
    await openRecap();
    await waitFor(() => expect(messages).toContain('Gagal mengekspor rekap pemakaian: disk penuh'));
    window.removeEventListener('barventis:toast', listen);
  });
});
