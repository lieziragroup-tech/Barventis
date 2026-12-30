// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import PoItemsTable from '../PoItemsTable';
import { buildPoPrintTable, poItemSummaryText } from '../poWorkflowHelpers';

const plain = [{ item_name: 'Susu UHT', unit: 'l', qty: 10, unit_price: 100, ordered_qty: null }];
const checked = [
  { item_name: 'Susu UHT', unit: 'l', qty: 10, ordered_qty: 10, unit_price: 100 },
  { item_name: 'Sirup', unit: 'btl', qty: 3, ordered_qty: 5, unit_price: 100 },
  { item_name: 'Gula Aren', unit: 'kg', qty: 0, ordered_qty: 2, unit_price: 900 },
];
const headers = () => screen.getAllByRole('columnheader').map((th) => th.textContent);
const cells = (name) => [...screen.getByText(name).closest('tr').querySelectorAll('td')].map((td) => td.textContent);

afterEach(cleanup);

describe('Tabel barang di detail PO', () => {
  it('PO yang belum diperiksa tetap satu kolom Qty', () => {
    render(<PoItemsTable items={plain} canSeePoPrices />);
    expect(headers()).toEqual(['#', 'Nama Bahan', 'Qty', 'Unit', 'Harga Satuan', 'Subtotal']);
  });

  it('PO yang sudah diperiksa: satu kolom Datang, angka pesanan hanya muncul bila berbeda', () => {
    render(<PoItemsTable items={checked} canSeePoPrices={false} />);
    expect(headers()).toEqual(['#', 'Nama Bahan', 'Datang', 'Unit']);
    expect(cells('Susu UHT')[2]).toBe('10');
    expect(cells('Sirup')[2]).toBe('3 dipesan 5');
    expect(cells('Gula Aren')[2]).toBe('Tidak datang dipesan 2');
  });
});

describe('Cetakan PO', () => {
  it('tanpa angka pesanan: kolom seperti semula', () => {
    const { columns, rows } = buildPoPrintTable(plain, true, 1000);
    expect(columns.map((c) => c.key)).toEqual(['no', 'item', 'qty', 'price', 'subtotal']);
    expect(rows[0].qty).toBe('10 l');
    expect(rows.at(-1)).toMatchObject({ item: 'TOTAL PEMBELIAN', subtotal: 'Rp 1.000' });
  });

  it('sesudah diperiksa: kolom Dipesan dan Datang, tanpa harga bila tidak boleh dilihat', () => {
    const { columns, rows } = buildPoPrintTable(checked, false, 1300);
    expect(columns.map((c) => c.label)).toEqual(['#', 'Nama Item', 'Dipesan', 'Datang']);
    expect(rows.map((r) => [r.ordered, r.qty])).toEqual([['10 l', '10'], ['5 btl', '3 (kurang 2)'], ['2 kg', 'Tidak datang']]);
  });
});

describe('Rincian item di ekspor Excel', () => {
  it('sesuai pesanan ditulis seperti semula; kurang dan tidak datang menyebut angka pesanan', () => {
    expect([...plain, ...checked].map(poItemSummaryText)).toEqual([
      'Susu UHT (10 l @ Rp 100)',
      'Susu UHT (10 l @ Rp 100)',
      'Sirup (3 btl @ Rp 100, dipesan 5)',
      'Gula Aren (tidak datang, dipesan 2 kg)',
    ]);
  });
});
