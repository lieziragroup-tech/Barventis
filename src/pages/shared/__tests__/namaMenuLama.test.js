import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Menu "Mutasi Gudang" sudah bernama "Barang dari Gudang". Dua teks layar ini sempat terlewat.
const pagesDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(join(pagesDir, file), 'utf8');

describe('teks layar tidak lagi memakai nama menu lama "Mutasi Gudang"', () => {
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
});
