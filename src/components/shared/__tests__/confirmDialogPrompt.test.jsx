// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import ConfirmDialogHost from '../ConfirmDialogHost';
import { confirmAction, promptAction } from '../../../utils/confirmDialog';

beforeAll(() => {
  // jsdom belum mengimplementasikan <dialog>.showModal()/close().
  HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
  HTMLDialogElement.prototype.close = function close() { this.open = false; };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete window.__bvConfirmHostMounted;
});

const confirmButton = (label) => screen.getByRole('button', { name: label });

describe('promptAction tanpa host (fallback)', () => {
  it('memakai window.prompt dan mengembalikan isian yang sudah di-trim', async () => {
    vi.spyOn(window, 'prompt').mockReturnValue('  Alasan uji  ');
    await expect(promptAction({ message: 'Alasan?' })).resolves.toBe('Alasan uji');
  });

  it('mengembalikan null bila window.prompt dibatalkan', async () => {
    vi.spyOn(window, 'prompt').mockReturnValue(null);
    await expect(promptAction({ message: 'Alasan?' })).resolves.toBeNull();
  });
});

describe('ConfirmDialogHost mode prompt', () => {
  it('konfirmasi ketik-nama: tombol baru aktif bila isian persis sama', async () => {
    render(<ConfirmDialogHost />);
    let result;
    let pending;
    await act(async () => {
      pending = promptAction({ title: 'Hapus permanen tenant', message: 'Ketik "demo-resto"', expected: 'demo-resto', confirmLabel: 'Hapus permanen', tone: 'danger' })
        .then((v) => { result = v; });
    });

    const input = screen.getByRole('textbox');
    expect(confirmButton('Hapus permanen').disabled).toBe(true);

    fireEvent.change(input, { target: { value: 'demo-rest' } });
    expect(confirmButton('Hapus permanen').disabled).toBe(true);

    // Klik saat nonaktif tidak boleh menyelesaikan dialog.
    fireEvent.click(confirmButton('Hapus permanen'));
    expect(result).toBeUndefined();

    fireEvent.change(input, { target: { value: '  demo-resto ' } });
    expect(confirmButton('Hapus permanen').disabled).toBe(false);

    await act(async () => { fireEvent.click(confirmButton('Hapus permanen')); await pending; });
    expect(result).toBe('demo-resto');
  });

  it('nama yang salah tidak pernah lolos, string tetap lama tidak lagi diterima', async () => {
    render(<ConfirmDialogHost />);
    let result;
    let pending;
    await act(async () => {
      pending = promptAction({ message: 'Ketik "demo-resto"', expected: 'demo-resto', confirmLabel: 'Hapus' }).then((v) => { result = v; });
    });
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Revisi sesuai catatan review' } });
    expect(confirmButton('Hapus').disabled).toBe(true);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Batal' })); await pending; });
    expect(result).toBeNull();
  });

  it('required: isian kosong ditolak, isian terisi dikembalikan', async () => {
    render(<ConfirmDialogHost />);
    let result;
    let pending;
    await act(async () => {
      pending = promptAction({ message: 'Alasan penolakan', required: true, confirmLabel: 'Tolak' }).then((v) => { result = v; });
    });
    expect(confirmButton('Tolak').disabled).toBe(true);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '   ' } });
    expect(confirmButton('Tolak').disabled).toBe(true);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: ' selisih belum dihitung ulang ' } });
    await act(async () => { fireEvent.click(confirmButton('Tolak')); await pending; });
    expect(result).toBe('selisih belum dihitung ulang');
  });

  it('Enter pada kolom isian mengonfirmasi hanya bila syarat terpenuhi', async () => {
    render(<ConfirmDialogHost />);
    let result;
    let pending;
    await act(async () => {
      pending = promptAction({ message: 'Alasan', required: true }).then((v) => { result = v; });
    });
    const input = screen.getByRole('textbox');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(result).toBeUndefined();
    fireEvent.change(input, { target: { value: 'ok' } });
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }); await pending; });
    expect(result).toBe('ok');
  });

  it('dialog prompt yang digantikan dialog lain mengembalikan null, bukan false', async () => {
    render(<ConfirmDialogHost />);
    let first;
    await act(async () => {
      promptAction({ message: 'pertama', required: true }).then((v) => { first = v; });
    });
    await act(async () => { confirmAction('kedua'); });
    expect(first).toBeNull();
  });
});

describe('ConfirmDialogHost mode konfirmasi biasa tidak berubah', () => {
  it('tidak menampilkan kolom isian dan mengembalikan true/false', async () => {
    render(<ConfirmDialogHost />);
    let yes;
    let pendingYes;
    await act(async () => { pendingYes = confirmAction({ message: 'Lanjutkan?', confirmLabel: 'Ya' }).then((v) => { yes = v; }); });
    expect(screen.queryByRole('textbox')).toBeNull();
    await act(async () => { fireEvent.click(confirmButton('Ya')); await pendingYes; });
    expect(yes).toBe(true);

    let no;
    let pendingNo;
    await act(async () => { pendingNo = confirmAction({ message: 'Lanjutkan?' }).then((v) => { no = v; }); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Batal' })); await pendingNo; });
    expect(no).toBe(false);
  });
});
