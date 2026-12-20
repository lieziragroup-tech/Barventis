import { describe, it, expect } from 'vitest';
import { detectTotalMismatch, summarizeTotalMismatches, resolvePurchaseUnit, pricePerMasterUnit, detectPriceDeviation, summarizePriceDeviations, findMissingExpiry } from '../purchaseImportChecks';

const idr = (n) => `Rp${Math.round(n).toLocaleString('id-ID')}`;

describe('TOTAL tertulis vs QTY x harga (empat baris nyata di workbook Oktober)', () => {
  const rows = [
    { name: 'daun mint', date: '2026-10-18', qty: 6, unitPrice: 10000, writtenTotal: 50000 },
    { name: 'Kelapa Muda Utuh', date: '2026-10-20', qty: 40, unitPrice: 11500, writtenTotal: 345000 },
    { name: 'daun mint', date: '2026-10-22', qty: 6, unitPrice: 10000, writtenTotal: 50000 },
    { name: 'air kelapa 1 L', date: '2026-10-25', qty: 8, unitPrice: 14500, writtenTotal: 145000 },
    { name: 'Jeruk Pontianak', date: '2026-10-01', qty: 5, unitPrice: 23000, writtenTotal: 115000 },
    { name: 'tanpa total', date: '2026-10-02', qty: 2, unitPrice: 1000, writtenTotal: 0 },
  ];

  it('mendeteksi tepat empat baris dan mengabaikan yang cocok atau kosong', () => {
    const found = rows.map(detectTotalMismatch).filter(Boolean);
    expect(found).toHaveLength(4);
    expect(found.map((m) => m.name)).toEqual(['daun mint', 'Kelapa Muda Utuh', 'daun mint', 'air kelapa 1 L']);
  });

  it('selisih bersih = Rp106.000 (QTY x harga lebih besar)', () => {
    const lines = summarizeTotalMismatches(rows.map(detectTotalMismatch).filter(Boolean), idr);
    expect(lines[0]).toMatch(/4 baris/);
    expect(lines[0]).toMatch(/lebih besar Rp106\.000/);
    expect(lines).toHaveLength(5); // ringkasan + 4 rincian
    expect(lines[2]).toMatch(/Kelapa Muda Utuh \(2026-10-20\): TOTAL di file Rp345\.000, QTY x harga Rp460\.000/);
  });

  it('selisih Rp1 (pembulatan) tidak dianggap berbeda', () => {
    expect(detectTotalMismatch({ writtenTotal: 100001, qty: 4, unitPrice: 25000, name: 'x', date: 'd' })).toBeNull();
  });

  it('rincian dibatasi dan sisanya diringkas', () => {
    const many = Array.from({ length: 13 }, (_, i) => ({ name: `b${i}`, date: 'd', written: 1, computed: 100 }));
    const lines = summarizeTotalMismatches(many, idr, 10);
    expect(lines).toHaveLength(12);
    expect(lines.at(-1)).toMatch(/3 baris lain/);
  });

  it('tanpa selisih tidak menghasilkan peringatan', () => {
    expect(summarizeTotalMismatches([], idr)).toEqual([]);
  });
});

describe('resolvePurchaseUnit', () => {
  const material = { id: 1, name: 'Jeruk Pontianak', unit: 'kg', full_pack: 'kg = 1000 gr' };
  const milk = { id: 2, name: 'Fresh Milk', unit: 'pck', full_pack: 'pck = 1000 gr', price: 19739 };
  const nanas = { id: 3, name: 'Nanas Honi', unit: 'kg', full_pack: 'kg = 1000 gr', price: 28000 };

  it('satuan kosong atau sama: dipakai tanpa peringatan dan tanpa faktor', () => {
    expect(resolvePurchaseUnit({ material, unitLabel: '' })).toEqual({ unit: 'kg', factor: 1, warning: null });
    expect(resolvePurchaseUnit({ material, unitLabel: 'KG' })).toMatchObject({ unit: 'KG', factor: 1, warning: null });
  });
  it('satuan yang bisa dikonversi dipertahankan (gr ke kg)', () => {
    expect(resolvePurchaseUnit({ material, unitLabel: 'gr' })).toMatchObject({ unit: 'gr', factor: 1, warning: null });
  });

  it('Fresh Milk "Carton" (3 @236.868) tidak ditebak: menunggu keputusan dengan opsi 1 Carton = 12 pck dari rasio harga', () => {
    const r = resolvePurchaseUnit({ material: milk, unitLabel: 'Carton', unitPrice: 236868 });
    expect(r.needsDecision).toBe(true);
    expect(r.options.map(o => o.value)).toEqual(['factor:12', 'factor:1']);
    expect(r.options[0].label).toMatch(/1 Carton = 12 pck/);
  });
  it('pilihan factor:12 mengubah satuan ke pck dengan faktor 12 (qty dikali, harga dibagi)', () => {
    const r = resolvePurchaseUnit({ material: milk, unitLabel: 'Carton', unitPrice: 236868, choice: 'factor:12' });
    expect(r).toMatchObject({ unit: 'pck', factor: 12 });
    expect(r.needsDecision).toBeUndefined();
    expect(r.warning).toMatch(/1 "Carton" dibaca sebagai 12 pck/);
  });
  it('Nanas Honi "pcs" (4 @38.000 vs kg @28.000): rasio 1,36 bukan bilangan bulat, jadi hanya opsi apa adanya', () => {
    const r = resolvePurchaseUnit({ material: nanas, unitLabel: 'pcs', unitPrice: 38000 });
    expect(r.needsDecision).toBe(true);
    expect(r.options.map(o => o.value)).toEqual(['factor:1']);
  });
  it('tanpa harga master/file hanya opsi apa adanya; pilihan tak valid tetap menunggu keputusan', () => {
    const r = resolvePurchaseUnit({ material: pckMaterial(), unitLabel: 'all' });
    expect(r.needsDecision).toBe(true);
    expect(r.options.map(o => o.value)).toEqual(['factor:1']);
    expect(resolvePurchaseUnit({ material: pckMaterial(), unitLabel: 'all', choice: 'factor:abc' }).needsDecision).toBe(true);
    expect(resolvePurchaseUnit({ material: pckMaterial(), unitLabel: 'all', choice: 'factor:0' }).needsDecision).toBe(true);
  });
});

function pckMaterial() {
  return { id: 4, name: 'Daun Mint', unit: 'pck', full_pack: 'pck = 50 gr' };
}

describe('penyimpangan harga nota vs harga master', () => {
  const dev = (name, filePrice, masterPrice) => detectPriceDeviation({ name, date: '2026-10-05', filePrice, masterPrice });

  it('contoh nyata workbook: bengkoang +25% di batas, biji selasih 5x, nutrijelly lychee 9x', () => {
    expect(dev('bengkoang', 25000, 20000)).toBeNull(); // tepat 25%: tidak ditandai
    expect(dev('bengkoang', 26000, 20000)).toMatchObject({ change: 0.3 });
    expect(dev('biji selasih', 56000, 11000).change).toBeCloseTo(4.09, 2);
    expect(dev('nutrijelly lychee', 50000, 5600).change).toBeGreaterThan(7);
  });
  it('harga turun juga ditandai; harga master/file kosong dilewati', () => {
    expect(dev('Coconut Srispy', 95000, 200000).change).toBeCloseTo(-0.525, 3);
    expect(dev('baru', 5000, 0)).toBeNull();
    expect(dev('gratis', 0, 5000)).toBeNull();
  });
  it('pricePerMasterUnit: satuan sama apa adanya, satuan terkonversi dibagi faktor, tak terkonversi null', () => {
    const kg = { id: 1, name: 'Jeruk', unit: 'kg', full_pack: 'kg = 1000 gr' };
    expect(pricePerMasterUnit({ material: kg, cartUnit: 'kg', cartUnitPrice: 23000 })).toBe(23000);
    expect(pricePerMasterUnit({ material: kg, cartUnit: 'gr', cartUnitPrice: 23 })).toBeCloseTo(23000, 6);
    expect(pricePerMasterUnit({ material: kg, cartUnit: 'Carton', cartUnitPrice: 1 })).toBeNull();
  });
  it('ringkasan: jumlah, ambang, dan rincian terbesar dulu dengan batas', () => {
    const list = [dev('A', 26000, 20000), dev('B', 56000, 11000), dev('C', 50000, 5600)];
    const lines = summarizePriceDeviations(list, idr, 2);
    expect(lines[0]).toMatch(/^3 baris memiliki selisih harga lebih dari 25%/);
    expect(lines[0]).toContain('Ubah harga master melalui menu Master Bahan.');
    expect(lines[1]).toMatch(/^C \(2026-10-05\): harga file Rp50\.000, harga master Rp5\.600 \(\+793%\)/);
    expect(lines[2]).toMatch(/^B /);
    expect(lines[3]).toBe('…dan 1 baris lain.');
    expect(summarizePriceDeviations([], idr)).toEqual([]);
  });
});

describe('tanggal expired wajib untuk bahan yang dilacak kedaluwarsanya', () => {
  it('hanya mengembalikan item dilacak yang tanggal expired-nya kosong', () => {
    const cart = [
      { name: 'Susu Segar', expiry_required: true, expiry_date: '' },
      { name: 'Susu UHT', expiry_required: true, expiry_date: '2027-03-01' },
      { name: 'Gula Pasir', expiry_required: false, expiry_date: '' },
      { name: 'Teh Melati', expiry_date: undefined },
      { name: 'Keju', expiry_required: true, expiry_date: '   ' },
    ];
    expect(findMissingExpiry(cart).map((i) => i.name)).toEqual(['Susu Segar', 'Keju']);
  });

  it('aman untuk keranjang kosong atau bukan array', () => {
    expect(findMissingExpiry([])).toEqual([]);
    expect(findMissingExpiry(null)).toEqual([]);
    expect(findMissingExpiry(undefined)).toEqual([]);
  });
});
