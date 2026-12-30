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
    expect(screen.getByRole('alert').textContent).toContain('Reject');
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
