import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  normalizeDateValue,
  resolveImportDate,
  findHeaderRowIndex,
  inspectWorkbookSheets,
  pickActiveSheet,
  summarizeDateRange,
} from '../excelImportParsing';

const purchaseColumns = [
  { key: 'tanggal', label: 'TANGGAL', required: false, type: 'date', fillDown: true },
  { key: 'material_name', label: 'NAMA ITEM', labels: ['NAMA ITEM', 'NAMA BAHAN'], required: true, type: 'string' },
  { key: 'qty', label: 'QTY', required: true, type: 'number' },
  { key: 'unit', label: 'Unit', required: false, type: 'string' },
  { key: 'unit_price', label: 'HARGA/KG', labels: ['HARGA/KG', 'HARGA/UNIT', 'HARGA SATUAN'], required: true, type: 'number' },
  { key: 'supplier_name', label: 'SUPPLIER', required: false, type: 'string' },
];

const opnameColumns = [
  { key: 'NAMA ITEM', label: 'NAMA ITEM', labels: ['NAMA ITEM', 'NAME OF ITEM', 'NAMA BAHAN'], required: true, type: 'string' },
  { key: 'KUANTITI', label: 'KUANTITI', labels: ['KUANTITI', 'SISA STOK'], required: true, type: 'number' },
  { key: 'UNIT', label: 'UNIT', required: false, type: 'string' },
];

// Meniru struktur SO BARISTA: sheet pertama MARKETLIST, judul di atas header, header di baris ke-2.
const buildWorkbook = (sheets) => {
  const wb = XLSX.utils.book_new();
  sheets.forEach(({ name, rows }) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name));
  return wb;
};

const pembelianRows = [
  ['Daftar Pembelian Harian', '', '', '', '', '', '', '', 'Daftar Pembelian Bahan Stock Dalam Satu bulan'],
  ['TANGGAL', 'NAMA ITEM', 'QTY', 'Unit', 'HARGA/KG', 'SUPPLIER', 'TOTAL', '', 'TANGGAL', 'NAMA ITEM', 'QTY'],
  [1, 'Jeruk Pontianak', 5, 'kg', 23000, 'Fresh Mandiri', 115000],
  ['', 'Lemon import', 2, 'kg', 55000, 'Fresh Mandiri', 110000],
  ['', '', '', '', '', '', 0],
  [2, 'Daun Mint', 5, 'pck', 10000, 'AEON', 50000],
];

describe('normalizeDateValue (perilaku lama tetap)', () => {
  it('angka serial Excel menjadi YYYY-MM-DD', () => {
    expect(normalizeDateValue(46300)).toBe('2026-10-05');
  });
  it('string DD/MM/YYYY dan ISO', () => {
    expect(normalizeDateValue('05/10/2026')).toBe('2026-10-05');
    expect(normalizeDateValue('2026-10-05')).toBe('2026-10-05');
  });
  it('kosong menjadi string kosong', () => {
    expect(normalizeDateValue('')).toBe('');
    expect(normalizeDateValue(null)).toBe('');
  });
});

describe('F-16: resolveImportDate membaca angka hari 1-31 dan mewarisi tanggal kosong', () => {
  const ref = '2026-10-15';

  it('angka 1 dan 31 dibaca sebagai hari pada bulan dan tahun acuan', () => {
    expect(resolveImportDate(1, { referenceDate: ref }).value).toBe('2026-10-01');
    expect(resolveImportDate(31, { referenceDate: ref }).value).toBe('2026-10-31');
    expect(resolveImportDate('7', { referenceDate: ref }).value).toBe('2026-10-07');
  });

  it('hari yang tidak ada pada bulan itu ditolak dengan pesan, bukan diganti diam-diam', () => {
    const r = resolveImportDate(31, { referenceDate: '2026-11-10' });
    expect(r.value).toBe('');
    expect(r.error).toBe('Tanggal 31 tidak ada pada bulan 11/2026.');
    expect(resolveImportDate(30, { referenceDate: '2026-02-10' }).error).toBe('Tanggal 30 tidak ada pada bulan 02/2026.');
    expect(resolveImportDate(29, { referenceDate: '2024-02-10' }).value).toBe('2024-02-29');
  });

  it('nomor seri tanggal Excel yang sebenarnya (di atas 31) tetap dibaca sebagai tanggal penuh', () => {
    expect(resolveImportDate(46300, { referenceDate: ref }).value).toBe('2026-10-05');
  });

  it('tanpa tanggal acuan, angka kecil memakai perilaku lama', () => {
    expect(resolveImportDate(1, {}).value).toBe('1899-12-31');
  });

  it('sel kosong mewarisi tanggal sebelumnya hanya bila fillDown aktif', () => {
    expect(resolveImportDate('', { referenceDate: ref, previousDate: '2026-10-03', fillDown: true }).value).toBe('2026-10-03');
    expect(resolveImportDate('', { referenceDate: ref, previousDate: '2026-10-03', fillDown: false }).value).toBe('');
    expect(resolveImportDate('', { referenceDate: ref, previousDate: '', fillDown: true }).value).toBe('');
  });

  it('tanggal penuh pada sel menggantikan warisan', () => {
    expect(resolveImportDate('2026-10-09', { referenceDate: ref, previousDate: '2026-10-03', fillDown: true }).value).toBe('2026-10-09');
  });
});

describe('F-15: findHeaderRowIndex dan pemilihan sheet', () => {
  it('menemukan header di baris ke-2 walau baris judul berisi dua sel terisi', () => {
    expect(findHeaderRowIndex(pembelianRows, purchaseColumns)).toBe(1);
  });

  it('menemukan header di baris ke-5 pada sheet stock opname dengan judul perusahaan di atasnya', () => {
    const rows = [
      ['UMATIS RESTO AND VENUE'], ['BSD CITY'], ['08197888123'], ['', '', 'RESTO'],
      ['No', 'Name Of Item', 'Unit', 'Harga', 'Sisa Stok', 'Total Price'],
      [1, 'Coffee Bean', 'pck/grm', 220000, 13, 2860000],
    ];
    expect(findHeaderRowIndex(rows, opnameColumns)).toBe(4);
  });

  it('tanpa kecocokan label, kembali ke baris pertama dengan lebih dari dua sel terisi', () => {
    const rows = [['judul'], ['a', 'b', 'c'], [1, 2, 3]];
    expect(findHeaderRowIndex(rows, purchaseColumns)).toBe(1);
  });

  it('workbook utuh: sheet pertama tidak cocok, sheet "Pembelian Harian" dipilih', () => {
    const wb = buildWorkbook([
      { name: 'MARKETLIST ', rows: [['Menu', 'Bahan'], ['x', 'y']] },
      { name: 'Pembelian Harian', rows: pembelianRows },
      { name: 'Pemakaian Harian', rows: [['TANGGAL', 'PEMAKAIAN']] },
    ]);
    const info = inspectWorkbookSheets(XLSX, wb, purchaseColumns);
    expect(info.matching).toEqual(['Pembelian Harian']);
    expect(info.checked).toEqual(['MARKETLIST ', 'Pembelian Harian', 'Pemakaian Harian']);
    expect(pickActiveSheet(info, /pembelian/i)).toBe('Pembelian Harian');
  });

  it('beberapa sheet cocok: petunjuk lokasi memilih Central, tanpa petunjuk memilih yang pertama', () => {
    const soRows = [
      ['No', 'Name Of Item', 'Unit', 'Harga', 'Sisa Stok'],
      [1, 'Coffee Bean', 'pck', 1, 2],
    ];
    const wb = buildWorkbook([
      { name: 'STOCK OPNAME RESTO', rows: soRows },
      { name: 'STOCK OPNAME CENTRAL', rows: soRows },
    ]);
    const info = inspectWorkbookSheets(XLSX, wb, opnameColumns);
    expect(info.matching).toEqual(['STOCK OPNAME RESTO', 'STOCK OPNAME CENTRAL']);
    expect(pickActiveSheet(info, /central/i)).toBe('STOCK OPNAME CENTRAL');
    expect(pickActiveSheet(info, /resto/i)).toBe('STOCK OPNAME RESTO');
    expect(pickActiveSheet(info, null)).toBe('STOCK OPNAME RESTO');
  });

  it('tidak ada sheet yang cocok: memakai sheet pertama dan melaporkan kolom yang hilang', () => {
    const wb = buildWorkbook([
      { name: 'A', rows: [['x', 'y', 'z'], [1, 2, 3]] },
      { name: 'B', rows: [['p', 'q', 'r'], [1, 2, 3]] },
    ]);
    const info = inspectWorkbookSheets(XLSX, wb, purchaseColumns);
    expect(info.matching).toEqual([]);
    expect(pickActiveSheet(info, null)).toBe('A');
    expect(info.missingByFirstSheet.map((c) => c.label)).toEqual(['NAMA ITEM', 'QTY', 'HARGA/KG']);
  });

  it('F-17: alias header "Name Of Item" dan "Sisa Stok" memenuhi kolom wajib opname', () => {
    const wb = buildWorkbook([{ name: 'SO', rows: [['No', 'Name Of Item', 'Unit', 'Harga', 'Sisa Stok'], [1, 'Teh', 'pcs', 1, 3]] }]);
    const info = inspectWorkbookSheets(XLSX, wb, opnameColumns);
    expect(info.matching).toEqual(['SO']);
  });
});

describe('summarizeDateRange', () => {
  it('menyebut rentang dan jumlah hari berbeda dari baris terpilih saja', () => {
    const rows = [
      { _selected: true, tanggal: '2026-10-02' },
      { _selected: true, tanggal: '2026-10-01' },
      { _selected: true, tanggal: '2026-10-01' },
      { _selected: false, tanggal: '2026-09-30' },
      { _selected: true, tanggal: '' },
    ];
    expect(summarizeDateRange(rows, 'tanggal')).toEqual({ min: '2026-10-01', max: '2026-10-02', days: 2, blanks: 1 });
  });

  it('tanpa tanggal sama sekali mengembalikan null', () => {
    expect(summarizeDateRange([{ _selected: true, tanggal: '' }], 'tanggal')).toBeNull();
  });
});
