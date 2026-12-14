import { expect, test } from 'vitest';
import { mergeWasteRowsById } from '../modules/beritaAcaraWasteRows';

const first = { id: 'wl-w-WST-3274', nama_barang: 'Bahan QA', jumlah: '1 pck' };
const second = { id: 'wl-w-WST-3275', nama_barang: 'Bahan QA', jumlah: '2 pck' };

test('dua ID dengan nama sama ditambahkan sekali dan tahan dua tarik ulang', () => {
  const fetched = [first, second, second];
  const firstPull = mergeWasteRowsById([first], fetched);
  expect(firstPull).toEqual([first, second]);
  expect(mergeWasteRowsById(firstPull, fetched)).toBe(firstPull);
  expect(mergeWasteRowsById([], fetched)).toEqual([first, second]);
});

test('nama dan jumlah yang diedit pada ID lama bertahan setelah dokumen dimuat ulang', () => {
  const edited = { ...first, nama_barang: 'Label setelah diedit', jumlah: '0.5 pck' };
  const manual = { id: 'w-1', nama_barang: 'Bahan QA', jumlah: '1 pck' };
  const legacy = { nama_barang: 'Bahan QA', jumlah: '1 pck' };
  const saved = JSON.parse(JSON.stringify([edited, manual, legacy]));
  expect(mergeWasteRowsById(saved, [first, second])).toEqual([edited, manual, legacy, second]);
});
