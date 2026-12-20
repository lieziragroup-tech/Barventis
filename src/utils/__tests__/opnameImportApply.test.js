import { describe, it, expect } from 'vitest';
import { applyOpnameImportRows } from '../opnameImportApply';

const item = (id, name, unit, price, full_pack) => ({ id, name, unit, price, full_pack, book_qty: 0, physical_qty: '', notes: '' });
const items = [
  item(1, 'Coffee Bean 50:50', 'pck', 220000, 'pck = 1000 gr'),
  item(2, 'Charger Co2 ISI', 'pck', 70000, 'pck = 10 pcs'),
  item(3, 'Daun Pandan', 'pck', 3000, 'pck = 50 gr'),
  item(4, 'Avocado Base Denali', 'pck', 104880, 'pck = 1000 gr'),
  item(5, 'Avocado Base Denali', 'pck', 104880, 'pck = 1000 gr'),
  item(6, 'Jeruk Pontianak', 'kg', 22000, 'kg = 1000 gr'),
];
const row = (name, qty, unit, price) => ({ 'NAMA ITEM': name, KUANTITI: qty, UNIT: unit, Price: price });

describe('applyOpnameImportRows', () => {
  it('cocok persis + satuan sejalan: terisi, Full/Broken dipecah, jumlah tetap', () => {
    const r = applyOpnameImportRows({ rows: [row('coffee bean 50:50', 13.3, 'pck/grm', 220000)], items });
    expect(r).toMatchObject({ success: 1, failed: 0 });
    expect(r.items[0]).toMatchObject({ physical_qty: 13.3, full_count: 13, broken_count: 0.3 });
    expect(r.items[0].full_count + r.items[0].broken_count).toBeCloseTo(13.3, 4);
  });

  it('tidak mengubah daftar item asli (state React tidak dimutasi)', () => {
    const before = JSON.stringify(items);
    applyOpnameImportRows({ rows: [row('Coffee Bean 50:50', 5, 'pck', 220000)], items });
    expect(JSON.stringify(items)).toBe(before);
  });

  it('label pck tetapi harga per pcs: dikonversi dan dicatat di peringatan', () => {
    const r = applyOpnameImportRows({ rows: [row('Charger Co2 ISI', 22, 'pck', 7000)], items });
    expect(r.items[1].physical_qty).toBeCloseTo(2.2, 4);
    expect(r.warnings.join(' ')).toMatch(/satuan isi/);
  });

  it('nama tidak ada: gagal + resolusi saran nama (tanpa opsi daftar baru di opname)', () => {
    const r = applyOpnameImportRows({ rows: [row('Coffee Bean', 2, 'pck', 220000)], items });
    expect(r).toMatchObject({ success: 0, failed: 1 });
    expect(r.resolutions).toHaveLength(1);
    expect(r.resolutions[0]).toMatchObject({ kind: 'name', rowKey: 'coffee bean' });
    expect(r.resolutions[0].options.map((o) => o.value)).toContain('map:Coffee Bean 50:50');
    expect(r.resolutions[0].options.map((o) => o.value)).not.toContain('new');
  });

  it('pilihan alias pengguna dipetakan dan dilaporkan', () => {
    const r = applyOpnameImportRows({
      rows: [row('Coffee Bean', 2, 'pck', 220000)], items,
      choices: { 'coffee bean': 'map:Coffee Bean 50:50' },
    });
    expect(r).toMatchObject({ success: 1, failed: 0 });
    expect(r.items[0].physical_qty).toBe(2);
    expect(r.warnings.join(' ')).toMatch(/dipetakan ke "Coffee Bean 50:50"/);
  });

  it('harga tidak sejalan: ditolak dengan resolusi satuan, bukan menebak', () => {
    const r = applyOpnameImportRows({ rows: [row('Daun Pandan', 2, 'pck', 5000)], items });
    expect(r).toMatchObject({ success: 0, failed: 1 });
    expect(r.items[2].physical_qty).toBe('');
    expect(r.resolutions[0]).toMatchObject({ kind: 'unit', key: 'unit:daun pandan', rowKey: 'daun pandan' });
    expect(r.resolutions[0].options.length).toBeGreaterThan(0);
  });

  it('pilihan faktor pengguna dipakai pada baris yang ditolak', () => {
    const r = applyOpnameImportRows({
      rows: [row('Daun Pandan', 2, 'pck', 5000)], items,
      choices: { 'unit:daun pandan': 'factor:1' },
    });
    expect(r).toMatchObject({ success: 1, failed: 0 });
    expect(r.items[2].physical_qty).toBe(2);
    expect(r.warnings.join(' ')).toMatch(/dipilih manual/);
  });

  it('jumlah nol diterima tanpa perlu bukti satuan', () => {
    const r = applyOpnameImportRows({ rows: [row('Jeruk Pontianak', 0, 'grm', 120000)], items });
    expect(r).toMatchObject({ success: 1, failed: 0 });
    expect(r.items[5].physical_qty).toBe(0);
  });

  it('nama ganda di master: yang pertama dipakai dan diberi peringatan sekali', () => {
    const r = applyOpnameImportRows({
      rows: [row('Avocado Base Denali', 1, 'pck', 104880), row('Avocado Base Denali', 2, 'pck', 104880)], items,
    });
    expect(r.items[3].physical_qty).toBe(2); // baris kedua menimpa yang pertama pada item yang sama
    expect(r.items[4].physical_qty).toBe('');
    expect(r.warnings.filter((w) => /2 bahan bernama/.test(w))).toHaveLength(1);
  });

  it('catatan lama dipertahankan bila file tidak punya catatan', () => {
    const withNote = items.map((i, idx) => (idx === 0 ? { ...i, notes: 'cek ulang' } : i));
    const r = applyOpnameImportRows({ rows: [row('Coffee Bean 50:50', 1, 'pck', 220000)], items: withNote });
    expect(r.items[0].notes).toBe('cek ulang');
  });
});
