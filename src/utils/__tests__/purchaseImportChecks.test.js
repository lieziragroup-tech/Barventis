import { describe, it, expect } from 'vitest';
import { detectTotalMismatch, summarizeTotalMismatches, resolvePurchaseUnit } from '../purchaseImportChecks';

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
  const pck = { id: 2, name: 'Daun Mint', unit: 'pck', full_pack: 'pck = 50 gr' };

  it('satuan kosong atau sama: dipakai tanpa peringatan', () => {
    expect(resolvePurchaseUnit({ material, unitLabel: '' })).toEqual({ unit: 'kg', warning: null });
    expect(resolvePurchaseUnit({ material, unitLabel: 'KG' })).toMatchObject({ unit: 'KG', warning: null });
  });
  it('satuan yang bisa dikonversi dipertahankan (gr ke kg)', () => {
    expect(resolvePurchaseUnit({ material, unitLabel: 'gr' })).toMatchObject({ unit: 'gr', warning: null });
  });
  it('satuan tak dikenal ("all") jatuh ke satuan master dengan peringatan', () => {
    const r = resolvePurchaseUnit({ material: pck, unitLabel: 'all' });
    expect(r.unit).toBe('pck');
    expect(r.warning).toMatch(/satuan "all"/);
  });
});
