import { expect, test } from 'vitest';
import { mergeBreakageRowsById, mergeWasteRowsById, productionResidueRows, wasteLogDayKey } from '../modules/beritaAcaraWasteRows';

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

test('pembatalan membuang hanya baris dengan ID log asal yang dikonfirmasi', () => {
  const manual = { id: 'w-1', nama_barang: first.nama_barang, jumlah: first.jumlah };
  const canceledIds = new Set([first.id]);
  const loaded = mergeWasteRowsById([first, manual, second], [], canceledIds);
  expect(loaded).toEqual([manual, second]);
  expect(mergeWasteRowsById(loaded, [first, second], canceledIds)).toEqual([manual, second]);
});

test('EOD tidak mengulang waste yang dibatalkan untuk bahan, tanggal, dan lokasi yang sama', () => {
  const canceled = wasteLogDayKey(7, '2026-12-11T12:00:00+07:00', 'resto');
  const activeLogDays = new Set([canceled]);
  const eod = [
    [7, '2026-12-11', 'RESTO'],
    [7, '2026-12-11', 'CENTRAL'],
    [7, '2026-12-12', 'RESTO'],
    [8, '2026-12-11', 'RESTO'],
  ];
  expect(eod.filter(row => !activeLogDays.has(wasteLogDayKey(...row)))).toEqual(eod.slice(1));
});

test('dua kejadian pecah bernama dan bertanggal sama tetap terpisah berdasarkan ID log', () => {
  const detail = { nama_barang: 'Gelas QA', nama_karyawan: 'Staf Bar', tanggal: '2026-12-11' };
  const logA = { id: 'wl-b-WST-100', ...detail };
  const logB = { id: 'wl-b-WST-101', ...detail };
  const overlappingAsset = { id: 'ao-b-400', ...detail };
  const fetched = [logA, logB, overlappingAsset];
  const firstPull = mergeBreakageRowsById([logA], fetched, new Set());
  expect(firstPull).toEqual([logA, logB]);
  expect(mergeBreakageRowsById(firstPull, fetched, new Set())).toBe(firstPull);
  expect(mergeBreakageRowsById(firstPull, fetched, new Set([logA.id]))).toEqual([logB]);
});

test('ampas produksi memakai ID batch dan tampil sekali tanpa menambah nilai waste', () => {
  const data = { material_name: 'Jeruk', residue_qty: '120.00', residue_unit: 'g', production_date: '2026-12-15', location: 'RESTO' };
  const residue = productionResidueRows([
    { ...data, batch_id: 'batch-a', batch_number: 'PRD-A' },
    { ...data, batch_id: 'batch-b', batch_number: 'PRD-B' },
    { ...data, batch_id: 'batch-c', residue_qty: 0 },
  ]);
  const firstPull = mergeWasteRowsById([first], residue);
  expect(firstPull.map(row => row.id)).toEqual([first.id, 'prep-residue-batch-a', 'prep-residue-batch-b']);
  expect(firstPull[1]).toMatchObject({ jumlah: '120.00 g', masa_expired: 'Ampas produksi · PRD-A · 2026-12-15 · RESTO', total_harga: 0 });
  expect(mergeWasteRowsById(firstPull, residue)).toBe(firstPull);
});
