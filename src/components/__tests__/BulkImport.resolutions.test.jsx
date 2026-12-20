// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import * as XLSX from 'xlsx';
import BulkImport from '../BulkImport';

afterEach(() => cleanup());

const columns = [
  { key: 'material_name', label: 'NAMA ITEM', labels: ['NAMA ITEM', 'NAMA BAHAN'], required: true, type: 'string' },
  { key: 'qty', label: 'QTY', required: true, type: 'number' },
  { key: 'unit_price', label: 'HARGA/KG', required: true, type: 'number' },
];

const opnameColumns = [
  { key: 'NAMA ITEM', label: 'NAMA ITEM', labels: ['NAMA ITEM', 'NAME OF ITEM'], required: true, type: 'string' },
  { key: 'KUANTITI', label: 'KUANTITI', labels: ['KUANTITI', 'SISA STOK'], required: true, type: 'number' },
];

const workbookFile = (sheets, name = 'x.xlsx') => {
  const wb = XLSX.utils.book_new();
  sheets.forEach(({ name: n, rows }) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), n));
  return new File([XLSX.write(wb, { type: 'array', bookType: 'xlsx' })], name);
};

const renderImport = (props) => render(
  <MemoryRouter>
    <BulkImport isOpen onClose={() => {}} onCommit={vi.fn()} type="materials" title="Import" {...props} />
  </MemoryRouter>
);

const upload = (container, file) => fireEvent.change(container.querySelector('input[type=file]'), { target: { files: [file] } });

const rowsSheet = [
  ['NAMA ITEM', 'QTY', 'HARGA/KG'],
  ['Jeruk Pontianak', 1, 100],
  ['jeruuk pontianak', 2, 200],
  ['Berry Smoothies', 3, 300],
];

describe('BulkImport: sheet yang dilewati (MARKETLIST bukan hasil hitung stok)', () => {
  const marketlist = { name: 'MARKETLIST ', rows: [['NO', 'NAMA ITEM', 'KUANTITI'], [1, 'Teh Market', 99]] };
  const resto = { name: 'STOCK OPNAME RESTO', rows: [['No', 'Name Of Item', 'Sisa Stok'], [1, 'Teh Resto', 3]] };

  it('MARKETLIST tidak ditawarkan walau kolomnya cocok, dan diberi catatan', async () => {
    const { container } = renderImport({ expectedColumns: opnameColumns, type: 'opname', sheetHint: /resto/i, sheetExclude: /marketlist/i });
    upload(container, workbookFile([marketlist, resto]));
    await waitFor(() => expect(screen.getByText('Teh Resto')).toBeTruthy());
    expect(screen.queryByText('Teh Market')).toBeNull();
    expect(screen.queryByLabelText('Pilih sheet')).toBeNull(); // hanya satu sheet yang cocok
    expect(container.textContent).toMatch(/Sheet dilewati \(bukan data yang dimaksud\):\s*MARKETLIST/);
  });

  it('hanya MARKETLIST yang cocok: ditolak dengan alasan yang jelas, bukan dibaca diam-diam', async () => {
    const { container } = renderImport({ expectedColumns: opnameColumns, type: 'opname', sheetExclude: /marketlist/i });
    upload(container, workbookFile([marketlist]));
    await waitFor(() => expect(container.textContent).toMatch(/MARKETLIST dilewati karena bukan data yang dimaksud/));
    expect(screen.queryByText('Teh Market')).toBeNull();
  });

  it('tanpa sheetExclude perilaku lama tetap (MARKETLIST dibaca)', async () => {
    const { container } = renderImport({ expectedColumns: opnameColumns, type: 'opname' });
    upload(container, workbookFile([marketlist]));
    await waitFor(() => expect(screen.getByText('Teh Market')).toBeTruthy());
  });
});

describe('BulkImport: panel "Perlu keputusan Anda"', () => {
  const firstResult = {
    success: 1,
    failed: 2,
    errors: [
      { row: 'jeruuk pontianak', error: 'Bahan baku belum terdaftar persis' },
      { row: 'Berry Smoothies', error: 'Bahan baku belum terdaftar di Master Data' },
    ],
    warnings: [],
    resolutions: [
      {
        key: 'jeruuk pontianak', rowKey: 'jeruuk pontianak', kind: 'name', title: 'jeruuk pontianak',
        options: [{ value: 'map:Jeruk Pontianak', label: 'Jeruk Pontianak (97%)', score: 0.97 }, { value: 'new', label: 'Daftarkan sebagai bahan baru' }],
        recommended: 'map:Jeruk Pontianak',
      },
      {
        key: 'berry smoothies', rowKey: 'berry smoothies', kind: 'name', title: 'Berry Smoothies',
        options: [{ value: 'new', label: 'Daftarkan sebagai bahan baru' }],
      },
    ],
    missingItems: [
      { name: 'jeruuk pontianak', unit: 'kg', price: 200 },
      { name: 'Berry Smoothies', unit: 'kg', price: 300 },
    ],
  };

  const importAndFail = async (onCommit, extra = {}) => {
    const utils = renderImport({ expectedColumns: columns, onCommit, ...extra });
    upload(utils.container, workbookFile([{ name: 'Sheet1', rows: rowsSheet }]));
    await waitFor(() => screen.getByText(/Import 3 Baris/));
    fireEvent.click(screen.getByText(/Import 3 Baris/));
    await waitFor(() => screen.getByText(/Perlu keputusan Anda \(2\)/));
    return utils;
  };

  it('tombol rekomendasi memilih hanya yang yakin; yang lain tetap kosong; terapkan mengulang HANYA baris terpilih', async () => {
    const onCommit = vi.fn()
      .mockResolvedValueOnce(firstResult)
      .mockResolvedValueOnce({ success: 1, failed: 0, errors: [], warnings: ['"jeruuk pontianak" dipetakan ke "Jeruk Pontianak" sesuai pilihan Anda.'] });
    const { container } = await importAndFail(onCommit);

    fireEvent.click(screen.getByText(/Pilih rekomendasi \(≥85%\): 1/));
    expect(screen.getByLabelText('Pilihan untuk jeruuk pontianak').value).toBe('map:Jeruk Pontianak');
    expect(screen.getByLabelText('Pilihan untuk Berry Smoothies').value).toBe('');

    fireEvent.click(screen.getByText(/Terapkan pilihan & ulangi import \(1\)/));
    await waitFor(() => expect(onCommit).toHaveBeenCalledTimes(2));

    const [retryRows, meta] = onCommit.mock.calls[1];
    expect(retryRows.map((r) => r.material_name)).toEqual(['jeruuk pontianak']);
    expect(retryRows[0]).not.toHaveProperty('_selected');
    expect(meta).toMatchObject({ isRetry: true, resolutionChoices: { 'jeruuk pontianak': 'map:Jeruk Pontianak' } });

    // 1 berhasil sebelumnya + 1 sekarang = 2; satu baris (Berry Smoothies) tetap gagal dan tetap diputuskan.
    await waitFor(() => expect(container.textContent).toMatch(/2\s*baris berhasil diimport, 1\s*baris gagal/));
    expect(screen.getByText(/Perlu keputusan Anda \(1\)/)).toBeTruthy();
    expect(container.textContent).toMatch(/Berry Smoothies/);
    expect(container.textContent).toMatch(/dipetakan ke "Jeruk Pontianak"/);
    // baris yang sudah diselesaikan tidak lagi tercantum sebagai gagal
    expect(container.textContent).not.toMatch(/jeruuk pontianak: Bahan baku/);
  });

  it('tanpa pilihan, tombol terapkan nonaktif (tidak ada tebakan otomatis)', async () => {
    const onCommit = vi.fn().mockResolvedValueOnce(firstResult);
    await importAndFail(onCommit);
    const apply = screen.getByText(/Terapkan pilihan & ulangi import \(0\)/).closest('button');
    expect(apply.disabled).toBe(true);
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('pilihan "daftarkan baru" mendaftarkan HANYA item yang dipilih, lalu mengulang barisnya', async () => {
    const onRegisterMissing = vi.fn().mockResolvedValue([{ id: 99, name: 'Berry Smoothies' }]);
    const onCommit = vi.fn()
      .mockResolvedValueOnce(firstResult)
      .mockResolvedValueOnce({ success: 1, failed: 0, errors: [], warnings: [] });
    await importAndFail(onCommit, { onRegisterMissing });

    fireEvent.change(screen.getByLabelText('Pilihan untuk Berry Smoothies'), { target: { value: 'new' } });
    fireEvent.click(screen.getByText(/Terapkan pilihan & ulangi import \(1\)/));
    await waitFor(() => expect(onCommit).toHaveBeenCalledTimes(2));

    expect(onRegisterMissing).toHaveBeenCalledTimes(1);
    expect(onRegisterMissing.mock.calls[0][0].map((m) => m.name)).toEqual(['Berry Smoothies']);
    const [retryRows, meta] = onCommit.mock.calls[1];
    expect(retryRows.map((r) => r.material_name)).toEqual(['Berry Smoothies']);
    expect(meta.newlyRegistered).toEqual([{ id: 99, name: 'Berry Smoothies' }]);
  });

  it('tombol "daftarkan yang tanpa saran" hanya muncul bila ada pendaftaran dan hanya memilih yang tanpa saran', async () => {
    const onRegisterMissing = vi.fn().mockResolvedValue([]);
    const onCommit = vi.fn().mockResolvedValueOnce(firstResult);
    await importAndFail(onCommit, { onRegisterMissing });
    fireEvent.click(screen.getByText(/Daftarkan yang tanpa saran sebagai bahan baru: 1/));
    expect(screen.getByLabelText('Pilihan untuk Berry Smoothies').value).toBe('new');
    expect(screen.getByLabelText('Pilihan untuk jeruuk pontianak').value).toBe(''); // punya saran, tidak ikut
  });

  it('pilihan alias lama tetap ikut pada pengulangan berikutnya (tidak tertimpa pilihan satuan)', async () => {
    const second = {
      success: 0, failed: 1, errors: [{ row: 'jeruuk pontianak', error: 'satuan tidak pasti' }], warnings: [],
      resolutions: [{ key: 'unit:jeruuk pontianak', rowKey: 'jeruuk pontianak', kind: 'unit', title: 'jeruuk pontianak', options: [{ value: 'factor:1', label: 'Tanpa konversi' }] }],
    };
    const onCommit = vi.fn()
      .mockResolvedValueOnce(firstResult)
      .mockResolvedValueOnce(second)
      .mockResolvedValueOnce({ success: 1, failed: 0, errors: [], warnings: [] });
    await importAndFail(onCommit);

    fireEvent.change(screen.getByLabelText('Pilihan untuk jeruuk pontianak'), { target: { value: 'map:Jeruk Pontianak' } });
    fireEvent.click(screen.getByText(/Terapkan pilihan & ulangi import \(1\)/));
    await waitFor(() => expect(onCommit).toHaveBeenCalledTimes(2));

    await waitFor(() => screen.getByLabelText('Pilihan untuk jeruuk pontianak'));
    fireEvent.change(screen.getByLabelText('Pilihan untuk jeruuk pontianak'), { target: { value: 'factor:1' } });
    fireEvent.click(screen.getByText(/Terapkan pilihan & ulangi import \(1\)/));
    await waitFor(() => expect(onCommit).toHaveBeenCalledTimes(3));

    expect(onCommit.mock.calls[2][1].resolutionChoices).toEqual({
      'jeruuk pontianak': 'map:Jeruk Pontianak',
      'unit:jeruuk pontianak': 'factor:1',
    });
    expect(onCommit.mock.calls[2][0].map((r) => r.material_name)).toEqual(['jeruuk pontianak']);
  });
});
