// Galat penegakan paket dari server (TP-3). Server menolak lewat trigger dengan SQLSTATE 53400 dan pesan:
//   PLAN_LIMIT|<sumber>|<batas paket>|<pemakaian saat ini>, PLAN_FEATURE|<fitur>, atau PLAN_SUSPENDED.
// Fungsi di sini hanya MENAFSIRKAN penolakan itu untuk tampilan; keputusan menolak selalu ada di server.
// Pesan sering dibungkus ("Gagal membuat cabang: PLAN_LIMIT|branches|1|1"), jadi polanya dicari di mana saja dalam teks.
const LIMIT_RE = /PLAN_LIMIT\|([a-z_]+)\|(\d+)\|(\d+)/;
const FEATURE_RE = /PLAN_FEATURE\|([a-z_]+)/;
const SUSPENDED_RE = /PLAN_SUSPENDED/;

const RESOURCE_LABEL = {
  branches: 'cabang aktif',
  users: 'akun aktif',
  recipes: 'resep (nama menu unik)',
  materials: 'bahan baku (nama unik)',
  pos_orders: 'transaksi kasir per hari',
};
const FEATURE_LABEL = {
  central_ibt: 'transfer stok Central ke cabang',
  po_flow: 'alur Purchase Order',
};
const NEXT_STEP = 'Hubungi admin Barventis untuk menaikkan paket.';

const textOf = (err) => {
  if (!err) return '';
  if (typeof err === 'string') return err;
  return [err.message, err.details, err.hint].filter((v) => typeof v === 'string').join(' ');
};

// Mengembalikan { kind: 'LIMIT' | 'FEATURE' | 'SUSPENDED', ... } atau null bila bukan penolakan paket.
export function parsePlanError(err) {
  const text = textOf(err);
  if (!text) return null;
  const limit = LIMIT_RE.exec(text);
  if (limit) return { kind: 'LIMIT', resource: limit[1], limit: Number(limit[2]), current: Number(limit[3]) };
  const feature = FEATURE_RE.exec(text);
  if (feature) return { kind: 'FEATURE', feature: feature[1] };
  if (SUSPENDED_RE.test(text)) return { kind: 'SUSPENDED' };
  return null;
}

export function planErrorMessage(parsed) {
  if (!parsed) return '';
  if (parsed.kind === 'LIMIT') {
    const label = RESOURCE_LABEL[parsed.resource] || parsed.resource;
    return `Batas ${label} pada paket Anda (${parsed.limit}) sudah tercapai. ${NEXT_STEP}`;
  }
  if (parsed.kind === 'FEATURE') {
    const label = FEATURE_LABEL[parsed.feature] || parsed.feature;
    return `Fitur ${label} tidak termasuk dalam paket Anda. ${NEXT_STEP}`;
  }
  return 'Langganan Anda sedang ditangguhkan, jadi data baru belum dapat ditambahkan. Data yang ada tetap aman. Hubungi admin Barventis untuk mengaktifkan kembali.';
}

// Untuk pesan galat tampilan: penolakan paket diganti kalimat jelas, galat lain tetap memakai awalan lama.
export function describeDbError(err, prefix = '') {
  const parsed = parsePlanError(err);
  if (parsed) return planErrorMessage(parsed);
  const text = textOf(err);
  return prefix ? `${prefix}${text}` : text;
}

// Untuk jalur yang meneruskan objek galat mentah: penolakan paket menjadi Error berpesan jelas (kode SQLSTATE dan hasil
// penguraian tetap terbawa); galat lain dikembalikan apa adanya, jadi penanganan yang sudah ada tidak berubah.
export function friendlyPlanError(err) {
  const parsed = parsePlanError(err);
  if (!parsed) return err;
  return Object.assign(new Error(planErrorMessage(parsed)), { code: err?.code, plan: parsed });
}
