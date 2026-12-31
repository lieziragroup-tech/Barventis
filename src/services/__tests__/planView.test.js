import { describe, expect, it } from 'vitest';
import {
  buildMeters, deriveBanners, describeValidity, formatDateId, hiddenFeatures, inviteGate, posHardCap,
} from '../planView';
import { NOW, customGrandfathered, forNonOwner, resto, umkm, withUsage } from './entitlementFixtures';

const meter = (ent, key) => buildMeters(ent).find((m) => m.key === key);
const ids = (banners) => banners.map((b) => b.id.split(':')[0]);

describe('TP-4 buildMeters: angka layar sama dengan get_my_entitlements_v1', () => {
  it('memetakan setiap sumber ke batas dan pemakaian yang dikirim server', () => {
    const ent = umkm({ usage: { branches: 1, users: 2, recipes: 40, materials: 120, pos_orders_today: 30 } });
    const rows = buildMeters(ent);
    expect(rows.map((r) => [r.key, r.used, r.limit])).toEqual([
      ['branches', 1, 1], ['users', 2, 3], ['recipes', 40, 100], ['materials', 120, 300], ['pos_orders', 30, 150],
    ]);
  });

  it('batas NULL berarti tanpa batas: tidak ada persen, tidak ada status', () => {
    const rows = buildMeters(customGrandfathered());
    for (const r of rows) {
      expect(r.hasLimit).toBe(false);
      expect(r.limit).toBeNull();
      expect(r.pct).toBeNull();
      expect(r.status).toBeNull();
      expect(r.tone).toBe('ok');
    }
  });

  it('pemakaian tidak tersedia (bukan Owner) menghasilkan used null tanpa status', () => {
    const rows = buildMeters(forNonOwner(umkm()));
    expect(rows.every((r) => r.used === null && r.pct === null && r.status === null)).toBe(true);
    expect(rows[0].limit).toBe(1);
  });

  it('ambang status: 79% ok, 80% hampir penuh, 99% hampir penuh, 100% penuh, 101% melebihi', () => {
    const at = (n) => meter(withUsage(umkm(), { recipes: n }), 'recipes'); // batas resep 100
    expect([at(79).tone, at(79).status]).toEqual(['ok', null]);
    expect([at(80).tone, at(80).status]).toEqual(['warn', 'Hampir penuh']);
    expect([at(99).tone, at(99).status]).toEqual(['warn', 'Hampir penuh']);
    expect([at(100).tone, at(100).status]).toEqual(['warn', 'Penuh']); // tepat di batas: peringatan, bukan bahaya
    expect([at(101).tone, at(101).status]).toEqual(['danger', 'Melebihi batas']);
    expect(at(101).pct).toBe(100);
  });

  it('batas kasir per hari memuat batas keras dengan kelonggaran 10%', () => {
    expect(meter(umkm(), 'pos_orders').hardCap).toBe(165);
    expect(meter(resto(), 'pos_orders').hardCap).toBe(1650);
    expect(posHardCap({ max_pos_orders_per_day: null })).toBeNull();
    expect(posHardCap({ max_pos_orders_per_day: 150, pos_soft_buffer_pct: 0 })).toBe(150);
    expect(posHardCap({ max_pos_orders_per_day: 150 })).toBe(165);
  });

  it('tanpa data hak paket, tidak ada baris', () => {
    expect(buildMeters(null)).toEqual([]);
  });
});

describe('TP-4 hiddenFeatures: menu fitur hanya berkurang saat penegakan menyala', () => {
  it('UMKM dengan penegakan menyala menyembunyikan Mutasi dan PO', () => {
    expect(hiddenFeatures(umkm())).toEqual(['central_ibt', 'po_flow']);
  });
  it('RESTO dan CUSTOM tidak menyembunyikan apa pun', () => {
    expect(hiddenFeatures(resto())).toEqual([]);
    expect(hiddenFeatures(customGrandfathered())).toEqual([]);
  });
  it('saklar mati: server tidak menolak, jadi menu tidak berkurang', () => {
    expect(hiddenFeatures(umkm({ enforcement_enabled: false }))).toEqual([]);
  });
  it('gagal terbuka: tanpa data, tanpa daftar fitur, atau Superadmin, tidak ada yang disembunyikan', () => {
    expect(hiddenFeatures(null)).toEqual([]);
    expect(hiddenFeatures(undefined)).toEqual([]);
    expect(hiddenFeatures({ enforcement_enabled: true })).toEqual([]);
    expect(hiddenFeatures({ superadmin: true, enforcement_enabled: true, features: { central_ibt: true, po_flow: true } })).toEqual([]);
  });
  it('fitur yang tidak bernilai true persis dianggap tidak ada', () => {
    expect(hiddenFeatures(umkm({ features: { central_ibt: true } }))).toEqual(['po_flow']);
  });
});

describe('TP-4 deriveBanners', () => {
  it('CUSTOM tanpa akhir periode dan pemakaian rendah: tidak ada banner', () => {
    expect(deriveBanners(customGrandfathered(), NOW)).toEqual([]);
    expect(deriveBanners(customGrandfathered({ usage: { branches: 9, users: 99, recipes: 999, materials: 9999, pos_orders_today: 9999 } }), NOW)).toEqual([]);
  });

  it('saklar mati atau tanpa data pemakaian (bukan Owner): tidak ada banner', () => {
    expect(deriveBanners(umkm({ state: 'GRACE', days_left: -2, enforcement_enabled: false }), NOW)).toEqual([]);
    expect(deriveBanners(forNonOwner(umkm({ state: 'GRACE' })), NOW)).toEqual([]);
    // Status SUSPENDED dikirim ke semua peran, tetapi banner (dengan tautan ke halaman Owner) hanya untuk Owner.
    expect(deriveBanners(forNonOwner(resto({ state: 'SUSPENDED' })), NOW)).toEqual([]);
    expect(deriveBanners(null, NOW)).toEqual([]);
  });

  it('GRACE: banner peringatan dengan sisa masa tenggang dihitung dari days_left negatif', () => {
    const [b] = deriveBanners(resto({ state: 'GRACE', days_left: -3 }), NOW);
    expect(b.tone).toBe('warn');
    expect(b.dismissible).toBe(true);
    expect(b.text).toContain('4 hari lagi'); // 7 hari tenggang dikurangi 3 hari terlewat
    expect(deriveBanners(resto({ state: 'GRACE', days_left: -7 }), NOW)[0].text).toContain('berakhir hari ini');
    expect(deriveBanners(resto({ state: 'GRACE', days_left: -1, grace_days: 14 }), NOW)[0].text).toContain('13 hari lagi');
  });

  it('TRIAL: banner hanya pada 7 hari terakhir (8 hari belum, 7 sudah, 0 hari hari ini)', () => {
    const trial = (days) => resto({ state: 'TRIAL', days_left: days, period_end: null, trial_ends_at: '2027-01-05T00:00:00Z' });
    expect(deriveBanners(trial(8), NOW)).toEqual([]);
    expect(deriveBanners(trial(7), NOW)).toHaveLength(1);
    expect(deriveBanners(trial(7), NOW)[0].title).toBe('Uji coba berakhir dalam 7 hari');
    expect(deriveBanners(trial(1), NOW)[0].title).toBe('Uji coba berakhir dalam 1 hari');
    expect(deriveBanners(trial(0), NOW)[0].title).toBe('Uji coba berakhir hari ini');
  });

  it('ACTIVE dengan akhir periode masih jauh atau sudah dekat: tidak ada banner (di luar kontrak TP-4)', () => {
    expect(deriveBanners(resto({ days_left: 3 }), NOW)).toEqual([]);
  });

  it('SUSPENDED: banner bahaya yang tidak bisa ditutup', () => {
    const [b] = deriveBanners(resto({ state: 'SUSPENDED', days_left: -40 }), NOW);
    expect(b).toMatchObject({ tone: 'danger', dismissible: false, id: 'suspended' });
    expect(b.text).toContain('Data yang ada tetap aman');
  });

  it('kuota kasir: 79% tidak ada, 80% info, 100% peringatan, batas keras bahaya', () => {
    const pos = (n) => withUsage(umkm(), { pos_orders_today: n }); // batas 150, batas keras 165
    expect(deriveBanners(pos(119), NOW)).toEqual([]);
    expect(ids(deriveBanners(pos(120), NOW))).toEqual(['pos-80']);
    expect(deriveBanners(pos(120), NOW)[0].tone).toBe('info');
    expect(ids(deriveBanners(pos(149), NOW))).toEqual(['pos-80']);
    expect(ids(deriveBanners(pos(150), NOW))).toEqual(['pos-100']);
    expect(deriveBanners(pos(150), NOW)[0].tone).toBe('warn');
    expect(deriveBanners(pos(150), NOW)[0].text).toContain('tinggal 15 transaksi');
    expect(ids(deriveBanners(pos(164), NOW))).toEqual(['pos-100']);
    const capped = deriveBanners(pos(165), NOW);
    expect(ids(capped)).toEqual(['pos-cap']);
    expect(capped[0]).toMatchObject({ tone: 'danger', dismissible: false });
  });

  it('paket tanpa batas kasir tidak pernah menampilkan banner kuota', () => {
    expect(deriveBanners(withUsage(customGrandfathered(), { pos_orders_today: 100000 }), NOW)).toEqual([]);
  });

  it('banner status dan kuota dapat muncul bersamaan, dan id yang bisa ditutup memuat tanggal WIB', () => {
    const ent = withUsage(resto({ state: 'GRACE', days_left: -1 }), { pos_orders_today: 1300 }); // 86% dari 1500
    const result = deriveBanners(ent, NOW);
    expect(ids(result)).toEqual(['grace', 'pos-80']);
    expect(result.find((b) => b.id.startsWith('pos-80')).id).toBe('pos-80:2026-12-29');
  });
});

describe('TP-4 inviteGate', () => {
  it('di batas akun aktif: diblokir dengan pesan yang mengajak menaikkan paket', () => {
    const gate = inviteGate(withUsage(umkm(), { users: 3 }), 0);
    expect(gate.blocked).toBe(true);
    expect(gate.message).toContain('(3)');
    expect(gate.message).toContain('menaikkan paket');
  });
  it('di bawah batas: terbuka; undangan menunggu yang memenuhi sisa slot hanya memberi catatan', () => {
    expect(inviteGate(withUsage(umkm(), { users: 2 }), 0)).toEqual({ blocked: false, message: null, note: null });
    const note = inviteGate(withUsage(umkm(), { users: 2 }), 1);
    expect(note.blocked).toBe(false);
    expect(note.note).toContain('1 undangan masih menunggu');
  });
  it('saklar mati, tanpa data, tanpa batas, atau tanpa usage: tidak memblokir', () => {
    expect(inviteGate(withUsage(umkm({ enforcement_enabled: false }), { users: 3 }), 0).blocked).toBe(false);
    expect(inviteGate(null, 0).blocked).toBe(false);
    expect(inviteGate(customGrandfathered(), 5).blocked).toBe(false);
    expect(inviteGate(forNonOwner(umkm()), 0).blocked).toBe(false);
  });
  it('SUSPENDED memblokir undangan', () => {
    expect(inviteGate(resto({ state: 'SUSPENDED' }), 0).blocked).toBe(true);
  });
});

describe('TP-4 teks masa berlaku', () => {
  it('formatDateId tanpa bergantung pada zona waktu perambah', () => {
    expect(formatDateId('2026-12-31')).toBe('31 Desember 2026');
    expect(formatDateId('2027-01-05')).toBe('5 Januari 2027');
    expect(formatDateId('')).toBe('');
    expect(formatDateId(null)).toBe('');
  });
  it('ACTIVE dengan akhir periode: sisa hari, hari ini, dan lewat', () => {
    expect(describeValidity(resto({ period_end: '2027-01-29', days_left: 31 }))).toBe('Berlaku sampai 29 Januari 2027 (31 hari lagi)');
    expect(describeValidity(resto({ period_end: '2026-12-29', days_left: 0 }))).toContain('berakhir hari ini');
    expect(describeValidity(resto({ state: 'GRACE', period_end: '2026-12-26', days_left: -3 }))).toBe('Berakhir 26 Desember 2026 (lewat 3 hari)');
  });
  it('TRIAL memakai tanggal akhir uji coba dalam WIB', () => {
    const ent = resto({ state: 'TRIAL', period_end: null, trial_ends_at: '2027-01-05T10:00:00Z', days_left: 7 });
    expect(describeValidity(ent)).toBe('Uji coba sampai 5 Januari 2027 (7 hari lagi)');
  });
  it('CUSTOM tanpa akhir periode', () => {
    expect(describeValidity(customGrandfathered())).toBe('Tanpa akhir periode (sesuai kontrak)');
  });
});
