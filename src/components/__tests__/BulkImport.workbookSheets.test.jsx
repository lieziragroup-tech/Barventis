// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import * as XLSX from 'xlsx';
import BulkImport from '../BulkImport';

afterEach(() => cleanup());

const purchaseColumns = [
  { key: 'tanggal', label: 'TANGGAL', required: false, type: 'date', fillDown: true },
  { key: 'material_name', label: 'NAMA ITEM', labels: ['NAMA ITEM', 'NAMA BAHAN'], required: true, type: 'string' },
  { key: 'qty', label: 'QTY', required: true, type: 'number' },
  { key: 'unit', label: 'Unit', required: false, type: 'string' },
  { key: 'unit_price', label: 'HARGA/KG', labels: ['HARGA/KG', 'HARGA/UNIT'], required: true, type: 'number' },
];

const opnameColumns = [
  { key: 'NAMA ITEM', label: 'NAMA ITEM', labels: ['NAMA ITEM', 'NAME OF ITEM'], required: true, type: 'string' },
  { key: 'KUANTITI', label: 'KUANTITI', labels: ['KUANTITI', 'SISA STOK'], required: true, type: 'number' },
];

// Workbook meniru SO BARISTA: sheet pertama bukan data pembelian; tanggal hanya angka hari pada
// baris pertama tiap hari.
const workbookFile = (sheets, name = 'so-barista.xlsx') => {
  const wb = XLSX.utils.book_new();
  sheets.forEach(({ name: n, rows }) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), n));
  const bytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return new File([bytes], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
};

const pembelianSheet = [
  ['Daftar Pembelian Harian'],
  ['TANGGAL', 'NAMA ITEM', 'QTY', 'Unit', 'HARGA/KG', 'SUPPLIER', 'TOTAL'],
  [1, 'Jeruk Pontianak', 5, 'kg', 23000, 'Fresh Mandiri', 115000],
  ['', 'Lemon import', 2, 'kg', 55000, 'Fresh Mandiri', 110000],
  ['', '', '', '', '', '', 0],
  [3, 'Daun Mint', 5, 'pck', 10000, 'AEON', 50000],
  [31, 'Gula Pasir', 8, 'pck', 17500, 'PT. Food Station', 140000],
];

const renderImport = (props) => render(
  <MemoryRouter>
    <BulkImport isOpen onClose={() => {}} onCommit={vi.fn()} type="materials" title="Import" {...props} />
  </MemoryRouter>
);

const upload = async (container, file) => {
  const input = container.querySelector('input[type=file]');
  fireEvent.change(input, { target: { files: [file] } });
};

describe('BulkImport: workbook berisi banyak sheet dan tanggal berupa angka hari', () => {
  it('F-15 + F-16: membaca sheet Pembelian Harian, hari 1-31 pada bulan acuan, sel kosong mewarisi tanggal', async () => {
    const { container } = renderImport({
      expectedColumns: purchaseColumns,
      sheetHint: /pembelian/i,
      referenceDate: '2026-10-15',
    });
    await upload(container, workbookFile([
      { name: 'MARKETLIST ', rows: [['Menu', 'Bahan'], ['x', 'y']] },
      { name: 'Pembelian Harian', rows: pembelianSheet },
    ]));

    await waitFor(() => expect(screen.getByText('Pembelian Harian')).toBeTruthy());
    expect(screen.getByText(/Sheet dibaca:/)).toBeTruthy();
    expect(container.textContent).toMatch(/4\s*baris dipilih/);
    // 1, 1 (diwariskan), 3, 31 => rentang 2026-10-01 s/d 2026-10-31, 3 hari berbeda
    expect(container.textContent).toMatch(/Rentang TANGGAL:\s*2026-10-01\s*s\/d\s*2026-10-31\s*\(3 hari\)/);
    // Jeruk Pontianak, Lemon import (tanpa tanggal, mewarisi) dan baris kosong yang dilewati
    // menampilkan 2026-10-01, bukan tanggal form.
    expect(screen.getAllByText('2026-10-01', { selector: 'td' }).length).toBe(3);
    // Tidak ada tanggal bergaya 1899/1900 seperti sebelum perbaikan.
    expect(container.textContent).not.toMatch(/189\d-|190\d-/);
  });

  it('hari 31 pada bulan 30 hari ditandai error, bukan diganti tanggal lain', async () => {
    const { container } = renderImport({
      expectedColumns: purchaseColumns,
      referenceDate: '2026-11-10',
    });
    await upload(container, workbookFile([{ name: 'Pembelian Harian', rows: pembelianSheet }], 'pembelian.xlsx'));

    await waitFor(() => expect(screen.getByText(/error \(auto-skip\)/)).toBeTruthy());
    expect(container.textContent).toMatch(/3\s*baris dipilih/);
    expect(container.textContent).toMatch(/2 error \(auto-skip\)/);
  });

  it('F-17: header "Name Of Item" dan "Sisa Stok" dikenali, sheet dipilih sesuai petunjuk lokasi', async () => {
    const so = (item, qty) => [
      ['UMATIS RESTO AND VENUE'], ['BSD CITY'], [''],
      ['No', 'Name Of Item', 'Unit', 'Harga', 'Sisa Stok', 'Total Price'],
      [1, item, 'pcs', 100, qty, 100 * qty],
    ];
    const { container } = renderImport({
      expectedColumns: opnameColumns,
      type: 'opname',
      sheetHint: /central/i,
    });
    await upload(container, workbookFile([
      { name: 'STOCK OPNAME RESTO', rows: so('Teh Resto', 3) },
      { name: 'STOCK OPNAME CENTRAL', rows: so('Teh Central', 9) },
    ]));

    await waitFor(() => expect(screen.getByText('Teh Central')).toBeTruthy());
    expect(screen.queryByText('Teh Resto')).toBeNull();
    expect(screen.getByLabelText('Pilih sheet')).toBeTruthy();
  });

  it('F-15: tidak ada sheet yang cocok, pesan menyebut kolom yang hilang dan sheet yang diperiksa', async () => {
    const { container } = renderImport({ expectedColumns: purchaseColumns });
    await upload(container, workbookFile([
      { name: 'A', rows: [['x', 'y', 'z'], [1, 2, 3]] },
      { name: 'B', rows: [['p', 'q', 'r'], [1, 2, 3]] },
    ]));

    await waitFor(() => expect(screen.getByText(/Kolom wajib tidak ditemukan: NAMA ITEM, QTY, HARGA\/KG \(sheet diperiksa: A, B\)/)).toBeTruthy());
  });

  it('file satu sheet berformat templat tetap bekerja seperti sebelumnya', async () => {
    const { container } = renderImport({ expectedColumns: purchaseColumns });
    await upload(container, workbookFile([{
      name: 'Data',
      rows: [
        ['TANGGAL', 'NAMA ITEM', 'QTY', 'Unit', 'HARGA/KG'],
        ['2026-08-30', 'Kopi Arabica', 5, 'kg', 150000],
      ],
    }]));

    await waitFor(() => expect(container.textContent).toMatch(/1\s*baris dipilih/));
    expect(screen.getByText('2026-08-30', { selector: 'td' })).toBeTruthy();
  });
});
