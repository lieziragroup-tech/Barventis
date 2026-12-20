import { describe, it, expect } from 'vitest';
import {
  BULK_ACCEPT_MIN_SCORE, scoreNameSimilarity, rankMaterialMatches, buildNameResolver,
  buildNameResolution, aliasesFromChoices, normalizeMaterialName,
} from '../materialNameMatch';

const master = [
  'Jeruk Pontianak', 'Manggo Yougurt', 'Peinapple juivce', 'Orange juice premium', 'Teh Dilmah (English Breakfast)',
  'Teh Dilmah (Berry Sensation)', 'Coffee Bean 50:50', 'Teh Tong tji harum', 'Mint syrup', 'Cinamon powder',
  'Avocado Base Denali', 'Avocado Base Denali', 'Bintang Crystal', 'Bintang Heineken', 'Plastik Take Away',
].map((name, i) => ({ id: i + 1, name }));

describe('scoreNameSimilarity', () => {
  it('sama persis = 1, beda spasi/huruf besar = 1, beda tanda baca saja = 0,98', () => {
    expect(scoreNameSimilarity('Jeruk Pontianak', 'jeruk  pontianak ')).toBe(1);
    expect(scoreNameSimilarity('Teh Tong-tji', 'Teh Tong tji')).toBe(0.98);
  });
  it('salah ketik nyata berskor tinggi', () => {
    expect(scoreNameSimilarity('jeruuk pontianak', 'Jeruk Pontianak')).toBeGreaterThanOrEqual(BULK_ACCEPT_MIN_SCORE);
    expect(scoreNameSimilarity('Manggo Yogurt', 'Manggo Yougurt')).toBeGreaterThanOrEqual(BULK_ACCEPT_MIN_SCORE);
    expect(scoreNameSimilarity('Dilmah (Chamomile)', 'Teh Dilmah (Chamomile)')).toBeGreaterThanOrEqual(BULK_ACCEPT_MIN_SCORE);
  });
  it('angka berbeda menurunkan skor di bawah ambang rekomendasi (1 L vs 200 ml)', () => {
    expect(scoreNameSimilarity('Susu UHT 1 L', 'Susu UHT 200 ml')).toBeLessThan(BULK_ACCEPT_MIN_SCORE);
  });
  it('perpanjangan nama (hanya satu sisi punya angka) tetap jadi saran (Coffee Bean vs Coffee Bean 50:50)', () => {
    expect(scoreNameSimilarity('Coffee Bean', 'Coffee Bean 50:50')).toBeGreaterThanOrEqual(0.75);
    expect(rankMaterialMatches('Coffee Bean', master)[0]?.name).toBe('Coffee Bean 50:50');
  });
  it('nama kosong = 0', () => {
    expect(scoreNameSimilarity('', 'x')).toBe(0);
  });
});

describe('rankMaterialMatches', () => {
  it('menyarankan bahan yang dimaksud lebih dulu, tanpa duplikat nama master', () => {
    const r = rankMaterialMatches('Avocado denali', master);
    expect(r.map((m) => m.name)).toEqual(['Avocado Base Denali']);
  });
  it('nama yang tidak mirip apa pun tidak diberi saran (Raisin syrup bukan Mint syrup)', () => {
    expect(rankMaterialMatches('Raisin syrup', master)).toEqual([]);
    expect(rankMaterialMatches('lemon poweder', master)).toEqual([]);
  });
  it('urutan skor menurun dan dibatasi limit', () => {
    const r = rankMaterialMatches('bintang', master, { limit: 1 });
    expect(r).toHaveLength(1);
  });
});

describe('buildNameResolver', () => {
  it('exact (abaikan huruf besar dan spasi ganda) dipetakan otomatis', () => {
    const resolve = buildNameResolver(master);
    expect(resolve('  jeruk   PONTIANAK ')).toMatchObject({ matched: 'exact', material: { name: 'Jeruk Pontianak' } });
  });
  it('nama mirip TIDAK dipetakan otomatis, hanya diberi saran', () => {
    const r = buildNameResolver(master)('jeruuk pontianak');
    expect(r.matched).toBe('none');
    expect(r.material).toBeNull();
    expect(r.suggestions[0].name).toBe('Jeruk Pontianak');
  });
  it('alias pilihan pengguna dipetakan', () => {
    const resolve = buildNameResolver(master, { 'coffee bean': 'Coffee Bean 50:50' });
    expect(resolve('Coffee Bean')).toMatchObject({ matched: 'alias', material: { name: 'Coffee Bean 50:50' } });
  });
  it('alias ke nama master yang tidak ada tidak dipetakan', () => {
    expect(buildNameResolver(master, { x: 'Tidak Ada' })('x').matched).toBe('none');
  });
  it('nama ganda di master dilaporkan lewat duplicates', () => {
    expect(buildNameResolver(master)('Avocado Base Denali').duplicates).toBe(2);
  });
});

describe('buildNameResolution / aliasesFromChoices', () => {
  it('rekomendasi hanya diisi bila skor >= ambang', () => {
    const good = buildNameResolution('jeruuk pontianak', rankMaterialMatches('jeruuk pontianak', master));
    expect(good.recommended).toBe('map:Jeruk Pontianak');
    const weak = buildNameResolution('Es Batu Kristal', [{ name: 'Es Batu', score: 0.8 }]);
    expect(weak.recommended).toBeUndefined();
  });
  it('opsi daftar baru hanya bila diizinkan', () => {
    expect(buildNameResolution('x', [], { allowNew: true }).options.map((o) => o.value)).toEqual(['new']);
    expect(buildNameResolution('x', []).options).toEqual([]);
  });
  it('kunci pilihan memakai nama ternormalisasi', () => {
    expect(buildNameResolution('  Jeruuk  Pontianak', []).key).toBe(normalizeMaterialName('jeruuk pontianak'));
  });
  it('hanya pilihan "map:" menjadi alias', () => {
    expect(aliasesFromChoices({ a: 'map:Jeruk Pontianak', b: 'new', 'unit:c': 'factor:0.1' })).toEqual({ a: 'Jeruk Pontianak' });
  });
});
