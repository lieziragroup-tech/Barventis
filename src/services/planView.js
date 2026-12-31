// Tampilan paket untuk Owner (TP-4): meter pemakaian, banner, gerbang menu, dan pra-cek undangan akun.
// HANYA untuk tampilan: keputusan menolak selalu ada di server (TP-3). Masukan semuanya hasil get_my_entitlements_v1,
// jadi angka di layar sama dengan yang dihitung SQL. Bila entitlements belum ada atau gagal dimuat, semua fungsi di sini
// gagal terbuka (tidak menyembunyikan menu, tidak memblokir, tidak menampilkan banner) supaya kegagalan jaringan
// tidak pernah mengurangi akses yang sebenarnya dimiliki.
import { wibDateString } from './planState';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

export const METER_DEFS = [
  { key: 'branches', label: 'Cabang aktif', limitKey: 'max_branches', usageKey: 'branches' },
  { key: 'users', label: 'Akun aktif', limitKey: 'max_active_users', usageKey: 'users' },
  { key: 'recipes', label: 'Resep (nama menu unik)', limitKey: 'max_recipes', usageKey: 'recipes' },
  { key: 'materials', label: 'Bahan baku (nama unik)', limitKey: 'max_materials', usageKey: 'materials' },
  { key: 'pos_orders', label: 'Transaksi kasir hari ini', limitKey: 'max_pos_orders_per_day', usageKey: 'pos_orders_today' },
];

export const FEATURE_DEFS = [
  { key: 'central_ibt', label: 'Transfer stok Central ke cabang' },
  { key: 'po_flow', label: 'Alur Purchase Order' },
];

// Batas keras order kasir per hari: batas paket ditambah kelonggaran (sama dengan rumus di bv2_assert_plan_limit).
export function posHardCap(limits) {
  const limit = limits?.max_pos_orders_per_day;
  if (!isNum(limit)) return null;
  const buffer = isNum(limits?.pos_soft_buffer_pct) ? limits.pos_soft_buffer_pct : 10;
  return Math.floor((limit * (100 + buffer)) / 100);
}

// Satu baris meter per sumber. used = null bila data pemakaian tidak tersedia (bukan Owner).
export function buildMeters(ent) {
  if (!ent) return [];
  return METER_DEFS.map((def) => {
    const limit = isNum(ent.limits?.[def.limitKey]) ? ent.limits[def.limitKey] : null;
    const used = isNum(ent.usage?.[def.usageKey]) ? ent.usage[def.usageKey] : null;
    const hasLimit = limit !== null;
    const pct = hasLimit && used !== null ? (limit === 0 ? (used > 0 ? 100 : 0) : Math.min(100, Math.round((used / limit) * 100))) : null;
    let tone = 'ok';
    let status = null;
    if (hasLimit && used !== null) {
      // Penuh (tepat di batas) adalah keadaan normal untuk paket kecil, mis. 1 dari 1 cabang: peringatan, bukan bahaya.
      // Merah hanya untuk melebihi batas (mis. setelah paket diturunkan).
      if (used > limit) { tone = 'danger'; status = 'Melebihi batas'; }
      else if (used >= limit) { tone = 'warn'; status = 'Penuh'; }
      else if (limit > 0 && used * 100 >= limit * 80) { tone = 'warn'; status = 'Hampir penuh'; }
    }
    return {
      key: def.key,
      label: def.label,
      used,
      limit,
      hasLimit,
      pct,
      tone,
      status,
      hardCap: def.key === 'pos_orders' ? posHardCap(ent.limits) : null,
    };
  });
}

// Fitur yang harus disembunyikan dari menu. Hanya bila penegakan menyala dan entitlements memuat daftar fitur:
// saat saklar mati server tidak menolak apa pun, jadi menu juga tidak boleh berkurang.
export function hiddenFeatures(ent) {
  if (!ent || ent.enforcement_enabled !== true) return [];
  const features = ent.features;
  if (!features || typeof features !== 'object') return [];
  return FEATURE_DEFS.map((f) => f.key).filter((key) => features[key] !== true);
}

const plural = (n) => `${n} hari`;

// Banner untuk Owner. Hanya muncul bila penegakan menyala (tanpa penegakan tidak ada akibat yang perlu diperingatkan)
// dan data pemakaian ada (field itu hanya dikirim server untuk Owner). Paket CUSTOM tanpa akhir periode tidak punya banner.
export function deriveBanners(ent, now = new Date()) {
  if (!ent || ent.enforcement_enabled !== true || !ent.usage) return [];
  const today = wibDateString(now);
  const banners = [];
  const left = isNum(ent.days_left) ? ent.days_left : null;

  if (ent.state === 'SUSPENDED') {
    banners.push({
      id: 'suspended', tone: 'danger', dismissible: false,
      title: 'Langganan ditangguhkan',
      text: 'Data yang ada tetap aman, tetapi data baru belum dapat ditambahkan. Hubungi admin Barventis untuk mengaktifkan kembali.',
    });
  } else if (ent.state === 'GRACE' && left !== null) {
    const remaining = left + (isNum(ent.grace_days) ? ent.grace_days : 7);
    banners.push({
      id: `grace:${today}`, tone: 'warn', dismissible: true,
      title: 'Masa langganan sudah berakhir',
      text: remaining > 0
        ? `Masa tenggang berlaku ${plural(remaining)} lagi. Setelah itu data baru tidak dapat ditambahkan. Hubungi admin Barventis untuk memperpanjang.`
        : 'Masa tenggang berakhir hari ini. Setelah itu data baru tidak dapat ditambahkan. Hubungi admin Barventis untuk memperpanjang.',
    });
  } else if (ent.state === 'TRIAL' && left !== null && left >= 0 && left <= 7) {
    banners.push({
      id: `trial:${today}`, tone: 'warn', dismissible: true,
      title: left === 0 ? 'Uji coba berakhir hari ini' : `Uji coba berakhir dalam ${plural(left)}`,
      text: 'Setelah uji coba berakhir, data baru tidak dapat ditambahkan. Hubungi admin Barventis untuk memilih paket.',
    });
  }

  const limit = ent.limits?.max_pos_orders_per_day;
  const used = ent.usage?.pos_orders_today;
  const cap = posHardCap(ent.limits);
  if (isNum(limit) && isNum(used) && cap !== null) {
    if (used >= cap) {
      banners.push({
        id: 'pos-cap', tone: 'danger', dismissible: false,
        title: 'Batas transaksi kasir hari ini tercapai',
        text: `${used} transaksi hari ini; batas paket ${limit}${cap > limit ? ` ditambah kelonggaran ${cap - limit}` : ''}. Transaksi baru ditolak sampai pukul 00.00 WIB.`,
      });
    } else if (used >= limit) {
      banners.push({
        id: `pos-100:${today}`, tone: 'warn', dismissible: true,
        title: 'Kuota transaksi kasir hari ini terlampaui',
        text: `${used} dari ${limit} transaksi. Kelonggaran tinggal ${cap - used} transaksi, setelah itu transaksi baru ditolak sampai pukul 00.00 WIB.`,
      });
    } else if (limit > 0 && used * 100 >= limit * 80) {
      banners.push({
        id: `pos-80:${today}`, tone: 'info', dismissible: true,
        title: 'Kuota transaksi kasir hari ini hampir habis',
        text: `${used} dari ${limit} transaksi sudah tercatat hari ini.`,
      });
    }
  }
  return banners;
}

// Pra-cek ramah sebelum Owner mengundang akun baru. Server tetap yang memutuskan (saat undangan dipakai mendaftar);
// ini hanya mencegah Owner membagikan undangan yang pasti ditolak. Hanya akun aktif yang memblokir; undangan yang
// masih menunggu hanya memunculkan catatan (undangan berlaku 24 jam dan bisa saja tidak dipakai).
export function inviteGate(ent, pendingInvites = 0) {
  const open = { blocked: false, message: null, note: null };
  if (!ent || ent.enforcement_enabled !== true || !ent.usage) return open;
  if (ent.state === 'SUSPENDED') {
    return { ...open, blocked: true, message: 'Langganan Anda sedang ditangguhkan, jadi akun baru belum dapat ditambahkan. Hubungi admin Barventis untuk mengaktifkan kembali.' };
  }
  const limit = ent.limits?.max_active_users;
  const used = ent.usage?.users;
  if (!isNum(limit) || !isNum(used)) return open;
  if (used >= limit) {
    return { ...open, blocked: true, message: `Batas akun aktif pada paket Anda (${limit}) sudah tercapai. Nonaktifkan akun yang tidak dipakai atau hubungi admin Barventis untuk menaikkan paket.` };
  }
  if (pendingInvites > 0 && used + pendingInvites >= limit) {
    return { ...open, note: `Akun aktif ${used} dari ${limit}, dan ${pendingInvites} undangan masih menunggu. Undangan di luar sisa slot akan ditolak saat didaftarkan.` };
  }
  return open;
}

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

// '2026-12-31' -> '31 Desember 2026'. Tanpa Intl/zona waktu agar hasilnya sama di semua peramban dan tes.
export function formatDateId(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr || ''));
  if (!m) return '';
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

// Kalimat masa berlaku untuk halaman Langganan.
export function describeValidity(ent) {
  if (!ent) return '';
  const left = isNum(ent.days_left) ? ent.days_left : null;
  if (ent.state === 'TRIAL' && ent.trial_ends_at) {
    const date = formatDateId(wibDateString(new Date(ent.trial_ends_at)));
    return left !== null && left >= 0 ? `Uji coba sampai ${date} (${left === 0 ? 'berakhir hari ini' : `${plural(left)} lagi`})` : `Uji coba sampai ${date}`;
  }
  if (ent.period_end) {
    const date = formatDateId(ent.period_end);
    if (left === null) return `Berlaku sampai ${date}`;
    if (left > 0) return `Berlaku sampai ${date} (${plural(left)} lagi)`;
    if (left === 0) return `Berlaku sampai ${date} (berakhir hari ini)`;
    return `Berakhir ${date} (lewat ${plural(-left)})`;
  }
  return 'Tanpa akhir periode (sesuai kontrak)';
}
