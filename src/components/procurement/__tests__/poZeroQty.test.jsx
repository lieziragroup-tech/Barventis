// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import PoReceiptCheckModal from '../PoReceiptCheckModal';
import PoPurchasingProcessModal from '../PoPurchasingProcessModal';

vi.mock('../../../lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn() }, isAdminRole: () => false }));

const items = [
  { material_id: 1, item_name: 'Susu UHT', unit: 'l', qty: 2, unit_price: 100 },
  { material_id: 2, item_name: 'Gula Aren', unit: 'kg', qty: 1, unit_price: 100 },
];
const button = (name) => screen.getByRole('button', { name });

afterEach(cleanup);

describe('Jumlah 0 tidak bisa disimpan', () => {
  it('checklist penerimaan: barang disebut dan tombol simpan mati, hidup lagi setelah diperbaiki', () => {
    render(<PoReceiptCheckModal invoice={{ id: 1, invoice_no: 'PO-1', items }} onSaveAndClose={vi.fn()} onClose={() => {}} />);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(button('Simpan Checklist & Keluar').disabled).toBe(false);

    const received = screen.getByText('Gula Aren').closest('tr').querySelector('input[type="number"]');
    fireEvent.change(received, { target: { value: '0' } });
    expect(screen.getByRole('alert').textContent).toContain('Jumlah barang PO harus lebih dari 0: Gula Aren.');
    expect(screen.getByRole('alert').textContent).toContain('centang "Tidak datang"');
    expect(button('Simpan Checklist & Keluar').disabled).toBe(true);

    fireEvent.change(received, { target: { value: '0.5' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(button('Simpan Checklist & Keluar').disabled).toBe(false);
  });

  it('proses PO oleh Purchasing: kedua tombol simpan mati', () => {
    const po = { id: 1, invoice_no: 'PO-1', supplier: 'S', original_supplier: 'S', items: [items[0], { ...items[1], qty: 0 }] };
    render(<PoPurchasingProcessModal reviewPoModal={po} setReviewPoModal={() => {}} onSaveReview={vi.fn()} onOpenCompare={() => {}} onClose={() => {}} />);
    expect(screen.getByRole('alert').textContent).toContain('Jumlah barang PO harus lebih dari 0: Gula Aren.');
    expect(button('Simpan Draft').disabled).toBe(true);
    expect(button('Proses PO (In Order)').disabled).toBe(true);
  });
});

const row = (name) => screen.getByText(name, { selector: 'td' }).closest('tr');
const received = (name) => row(name).querySelector('input[type="number"]');
const notArrived = (name) => screen.getByRole('checkbox', { name: `${name} tidak datang` });
const openChecklist = (rows, onSave = vi.fn()) => {
  render(<PoReceiptCheckModal invoice={{ id: 1, invoice_no: 'PO-1', items: rows }} onSaveAndClose={onSave} onClose={() => {}} />);
  return onSave;
};
const save = () => fireEvent.click(button('Simpan Checklist & Keluar'));

describe('Barang tidak datang di checklist penerimaan', () => {
  it('dicentang: jumlah terkunci di 0 dan ikut terkirim bertanda; batal centang mengembalikan angka pesanan', () => {
    const onSave = openChecklist(items);
    fireEvent.click(notArrived('Gula Aren'));
    expect(received('Gula Aren').value).toBe('0');
    expect(received('Gula Aren').disabled).toBe(true);
    expect(screen.queryByRole('alert')).toBeNull();

    save();
    const payload = onSave.mock.calls[0][0];
    expect(payload.items.map((i) => [i.qty, i.not_arrived])).toEqual([[2, false], [0, true]]);
    expect(payload.receipt_check_items[1]).toMatchObject({ po_qty: 1, received_qty: 0, not_arrived: true, matched: false });

    fireEvent.click(notArrived('Gula Aren'));
    expect(received('Gula Aren').value).toBe('1');
    expect(received('Gula Aren').disabled).toBe(false);
    save();
    expect(onSave.mock.calls[1][0].items[1]).toMatchObject({ qty: 1, not_arrived: false });
  });

  it('semua dicentang: tombol simpan mati dan diarahkan ke Reject', () => {
    openChecklist(items);
    fireEvent.click(notArrived('Susu UHT'));
    fireEvent.click(notArrived('Gula Aren'));
    expect(screen.getByRole('alert').textContent).toContain('Minimal satu barang harus datang. Bila tidak ada, tutup checklist lalu pilih Reject.');
    expect(screen.getByRole('alert').textContent).not.toContain('centang "Tidak datang"');
    expect(button('Simpan Checklist & Keluar').disabled).toBe(true);
  });

  it('dibuka lagi: tetap tercentang, dan Qty PO memakai angka pesanan', () => {
    openChecklist([{ ...items[0], qty: 6, ordered_qty: 10 }, { ...items[1], qty: 0, ordered_qty: 3 }]);
    expect(notArrived('Gula Aren').checked).toBe(true);
    expect(notArrived('Susu UHT').checked).toBe(false);
    expect(row('Susu UHT').textContent).toContain('10');
    expect(received('Susu UHT').value).toBe('6');
    expect(row('Gula Aren').textContent).toContain('3');
    expect(received('Gula Aren').value).toBe('0');
    fireEvent.click(notArrived('Gula Aren'));
    expect(received('Gula Aren').value).toBe('3');
  });
});
