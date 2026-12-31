import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Nama menu sudah diganti ("Barang dari Gudang", "Daftar Bahan"). Teks layar ini sempat terlewat.
const pagesDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(join(pagesDir, file), 'utf8');

describe('teks layar tidak lagi memakai nama menu lama', () => {
  it('tab riwayat di rincian bahan bernama "Riwayat Stok"', () => {
    const source = read('StockLedger.jsx');
    expect(source).toContain('>Riwayat Stok</button>');
    expect(source).not.toContain('>Mutasi Gudang</button>');
  });

  it('judul kotak aturan di halaman transfer memakai nama menu sekarang', () => {
    const source = read('InterBranchTransfer.jsx');
    expect(source).toContain('<strong>Aturan Barang dari Gudang:</strong>');
    expect(source).not.toContain('Aturan Akuntansi Mutasi Gudang');
  });

  it('peringatan hapus bahan di panel Owner menyebut "Daftar Bahan"', () => {
    const source = read('../owner/TenantAdminPanel.jsx');
    expect(source).toContain('Menghapus seluruh nama bahan baku (Daftar Bahan).');
    expect(source).not.toContain('bahan baku (Stock Ledger)');
  });

  it('keadaan kosong di tab Barang dari Gudang milik Owner memakai nama itu', () => {
    const source = read('OwnerMonitorHub.jsx');
    expect(source).toContain('Belum ada riwayat Barang dari Gudang.');
    expect(source).not.toMatch(/riwayat mutasi gudang/i);
  });

  it('pesan gagal simpan dan peringatan biaya menyebut "hitung stok"', () => {
    const api = read('../../services/api.js');
    expect(api).toContain('Gagal memeriksa hitung stok periode ini: ');
    expect(api).toContain('`Hitung stok ${currentMonth}/${currentYear} lokasi ${location} sudah ');
    expect(api).toContain('Gagal mengganti draft hitung stok: ');
    expect(api).toContain('Gagal menghapus draft hitung stok lama: ');
    expect(api).not.toMatch(/(memeriksa|draft) stock opname|`Stock opname/i);
    expect(read('CostControl.jsx')).toContain('atau hitung stok pada periode ini.');
  });
});
