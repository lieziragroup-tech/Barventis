import { describe, it, expect } from 'vitest';
import { resolveOpnameQuantity, splitFullBroken } from '../opnameImportUnits';

const mat = (name, unit, price, full_pack) => ({ id: 1, name, unit, price, full_pack });

describe('resolveOpnameQuantity (kasus nyata workbook SO BARISTA vs master)', () => {
  it('satuan sama dan harga sama: terima apa adanya (Coffee Bean "pck/grm")', () => {
    const r = resolveOpnameQuantity({ qty: 13, fileUnit: 'pck/grm', filePrice: 220000, material: mat('Coffee Bean 50:50', 'pck', 220000, 'pck = 1000 gr') });
    expect(r).toMatchObject({ ok: true, qty: 13, factor: 1, note: null });
  });

  it('selisih harga wajar (<=25%) tetap dianggap satuan yang sama (Chocolate)', () => {
    const r = resolveOpnameQuantity({ qty: 1, fileUnit: 'pck/grm', filePrice: 135000, material: mat('Chocolate', 'pck', 156000, 'pck = 1000 gr') });
    expect(r).toMatchObject({ ok: true, qty: 1, factor: 1 });
  });

  it('label "grm" tetapi harga per kemasan: dibaca sebagai satuan stok, bukan gram (Cinamon powder)', () => {
    const r = resolveOpnameQuantity({ qty: 0.2, fileUnit: 'grm', filePrice: 284000, material: mat('Cinamon powder', 'pck', 284000, 'pck = 1000 gr') });
    expect(r).toMatchObject({ ok: true, qty: 0.2, factor: 1 });
    expect(r.note).toMatch(/dibaca sebagai "pck"/);
  });

  it('label "pck" tetapi harga per pcs (1/10 harga kemasan): dikonversi ke kemasan (Charger Co2)', () => {
    const r = resolveOpnameQuantity({ qty: 3, fileUnit: 'pck', filePrice: 7000, material: mat('Charger Co2 ISI', 'pck', 70000, 'pck = 10 pcs') });
    expect(r).toMatchObject({ ok: true, qty: 0.3 });
    expect(r.note).toMatch(/satuan isi/);
  });

  it('label pcs dengan harga per pcs pada bahan berkemasan 75 pcs: konversi 1/75 (Gula Stick)', () => {
    const r = resolveOpnameQuantity({ qty: 75, fileUnit: 'pcs', filePrice: 930, material: mat('Gula Stick White Sugar', 'pck', 70000, 'pck = 75 pcs') });
    expect(r.ok).toBe(true);
    expect(r.qty).toBeCloseTo(1, 3);
  });

  it('harga file 25x harga master pada satuan sama: ditolak, tidak menebak (Cup Glass Ice)', () => {
    const r = resolveOpnameQuantity({ qty: 3, fileUnit: 'pcs', filePrice: 18250, material: mat('Cup Glass Ice', 'pcs', 730, 'pcs = 1 pcs') });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/tidak sejalan/);
  });

  it('harga file jauh dari harga master (Daun Pandan Rp5.000 vs Rp3.000 per pck): ditolak dengan alasan', () => {
    const r = resolveOpnameQuantity({ qty: 4, fileUnit: 'pck', filePrice: 5000, material: mat('Daun Pandan', 'pck', 3000, 'pck = 50 gr') });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Rp5\.000/);
    expect(r.error).toMatch(/Rp3\.000/);
    expect(r.options.length).toBeGreaterThan(0); // pengguna bisa memilih manual
  });

  it('isi kemasan tidak cocok persis (Berry Much 1/8 vs 1/6): ditolak', () => {
    const r = resolveOpnameQuantity({ qty: 2, fileUnit: 'pck', filePrice: 11655, material: mat('Berry Much', 'pck', 93240, 'pck = 6 pcs') });
    expect(r.ok).toBe(false);
  });

  it('gram ke kg bila harga sejalan', () => {
    const r = resolveOpnameQuantity({ qty: 500, fileUnit: 'gr', filePrice: 22, material: mat('Jeruk Pontianak', 'kg', 22000, 'kg = 1000 gr') });
    expect(r).toMatchObject({ ok: true, qty: 0.5 });
  });

  it('tanpa harga: label yang sama diterima, label yang bisa dikonversi dikonversi, yang tidak dikenal ditolak', () => {
    const m = mat('Bahan X', 'kg', 0, 'kg = 1000 gr');
    expect(resolveOpnameQuantity({ qty: 2, fileUnit: 'kg', material: m })).toMatchObject({ ok: true, qty: 2 });
    expect(resolveOpnameQuantity({ qty: 500, fileUnit: 'gr', material: m })).toMatchObject({ ok: true, qty: 0.5 });
    const bad = resolveOpnameQuantity({ qty: 2, fileUnit: 'karung', material: m });
    expect(bad.ok).toBe(false);
    expect(bad.error).toMatch(/karung/);
  });

  it('satuan kosong di file dianggap satuan stok', () => {
    expect(resolveOpnameQuantity({ qty: 7, fileUnit: '', material: mat('Bahan Y', 'pcs', 0) })).toMatchObject({ ok: true, qty: 7, factor: 1 });
  });

  it('Crtn dan crtn dianggap sama', () => {
    expect(resolveOpnameQuantity({ qty: 2, fileUnit: 'crtn', filePrice: 351000, material: mat('Bali Hai Draft', 'Crtn', 351000, 'Crtn = 24 pcs') }))
      .toMatchObject({ ok: true, qty: 2 });
  });

  it('jumlah 0 selalu diterima walau harga tidak sejalan (Jeruk Pontianak "grm" 0)', () => {
    const r = resolveOpnameQuantity({ qty: 0, fileUnit: 'grm', filePrice: 120000, material: mat('Jeruk Pontianak', 'kg', 22000, 'kg = 1000 gr') });
    expect(r).toMatchObject({ ok: true, qty: 0, factor: 1 });
  });

  it('jumlah negatif atau bukan angka ditolak', () => {
    expect(resolveOpnameQuantity({ qty: -1, fileUnit: 'pck', material: mat('Z', 'pck', 0) }).ok).toBe(false);
    expect(resolveOpnameQuantity({ qty: 'abc', fileUnit: 'pck', material: mat('Z', 'pck', 0) }).ok).toBe(false);
  });
});

describe('splitFullBroken', () => {
  it('bagian utuh jadi Full, pecahan jadi Broken, jumlah tetap', () => {
    expect(splitFullBroken(13)).toEqual({ full: 13, broken: 0 });
    expect(splitFullBroken(0.3)).toEqual({ full: 0, broken: 0.3 });
    expect(splitFullBroken(1.5)).toEqual({ full: 1, broken: 0.5 });
    expect(splitFullBroken(0)).toEqual({ full: 0, broken: 0 });
  });
  it('galat floating point tidak memecah angka bulat', () => {
    const s = splitFullBroken(0.1 + 0.2 + 2.7);
    expect(s.full + s.broken).toBeCloseTo(3, 4);
  });
  it('nilai tidak valid menjadi nol', () => {
    expect(splitFullBroken('x')).toEqual({ full: 0, broken: 0 });
    expect(splitFullBroken(-2)).toEqual({ full: 0, broken: 0 });
  });
});
