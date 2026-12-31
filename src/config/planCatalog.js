// Satu sumber harga dan batas untuk halaman publik.
// Nilai harus sama dengan seed di supabase/migrations/20261227000000_plans_catalog_and_subscriptions.sql
// (dijaga oleh src/config/__tests__/planCatalog.parity.test.js).
// Harga ditampilkan tanpa klaim PPN sampai status PKP diketahui (D-P2).

export const PLAN_CATALOG = [
  {
    code: 'UMKM',
    name: 'UMKM',
    priceIdr: 50000,
    limits: {
      max_branches: 1,
      max_active_users: 3,
      max_recipes: 100,
      max_materials: 300,
      max_pos_orders_per_day: 150,
      pos_soft_buffer_pct: 10,
    },
    features: { central_ibt: false, po_flow: false },
  },
  {
    code: 'RESTO',
    name: 'Resto',
    priceIdr: 199000,
    limits: {
      max_branches: 3,
      max_active_users: 15,
      max_recipes: 500,
      max_materials: 1500,
      max_pos_orders_per_day: 1500,
      pos_soft_buffer_pct: 10,
    },
    features: { central_ibt: true, po_flow: true },
  },
  {
    code: 'CUSTOM',
    name: 'Custom',
    priceIdr: null, // harga sesuai kontrak; tidak ditampilkan angka
    limits: {
      max_branches: null,
      max_active_users: null,
      max_recipes: null,
      max_materials: null,
      max_pos_orders_per_day: null,
      pos_soft_buffer_pct: 10,
    },
    features: { central_ibt: true, po_flow: true },
  },
];

// Uji coba dibuat oleh tim Barventis per tenant (status TRIAL), bukan pendaftaran mandiri.
export const TRIAL_DAYS = 14;

export const getPlan = (code) => PLAN_CATALOG.find((plan) => plan.code === code);

const number = (value) => value.toLocaleString('id-ID');

export const formatPlanPrice = (plan) =>
  plan.priceIdr === null ? 'Sesuai kontrak' : `Rp${number(plan.priceIdr)}`;

// Daftar fitur untuk kartu harga. Hanya memuat hal yang benar-benar ada di sistem.
export function planHighlights(plan) {
  if (plan.code === 'CUSTOM') {
    return [
      'Jumlah cabang dan akun sesuai kebutuhan',
      'Resep, bahan baku, dan transaksi kasir sesuai kontrak',
      'Gudang Central, mutasi antar cabang, dan Purchase Order 7 tahap',
      'Semua fitur paket Resto',
    ];
  }

  const { limits, features } = plan;
  const items = [
    `${number(limits.max_branches)} cabang${limits.max_branches > 1 ? ' (termasuk Gudang Central)' : ''}`,
    `${number(limits.max_active_users)} akun aktif, termasuk Owner`,
    `${number(limits.max_recipes)} resep menu`,
    `${number(limits.max_materials)} bahan baku`,
    `Kasir bawaan hingga ${number(limits.max_pos_orders_per_day)} transaksi per hari`,
    'Stok harian, kartu stok, resep dan HPP, serta laporan Biaya Bahan',
    'Impor penjualan dari file ESB',
  ];
  if (features.central_ibt) items.push('Gudang Central dan mutasi antar cabang');
  if (features.po_flow) items.push('Purchase Order 7 tahap');
  return items;
}
