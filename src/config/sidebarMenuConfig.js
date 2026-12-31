import {
  LayoutDashboard,
  ClipboardCheck,
  PackageCheck,
  GlassWater,
  Scissors,
  ShoppingBag,
  Truck,
  BookOpen,
  BarChart3,
  FileCheck2,
  Settings,
  Building2,
  AlertCircle,
  Users,
  FileSpreadsheet,
  ScrollText,
  ShieldAlert,
  Receipt,
  CreditCard
} from 'lucide-react';

// Tab bawaan halaman hub, dipakai untuk menentukan menu aktif saat URL tidak membawa ?tab=.
const DEFAULT_HUB_TABS = {
  '/dashboard/procurement': 'invoicing',
  '/dashboard/daily-inventory': 'bahan',
  '/dashboard/pricing-cogs': 'cogs-all',
  '/dashboard/sistem': 'stock-ledger',
};

// Footer ponsel memuat paling banyak empat tujuan; slot kelima selalu tombol Menu (pembuka sidebar).
const TAB_BAR_LIMIT = 4;

const pathOf = (item) => String(item.to).split('?')[0];
const tabOf = (item) => new URLSearchParams(String(item.to).split('?')[1] || '').get('tab');

// Tujuan footer diambil dari item sidebar, jadi nama, ikon, dan tautannya tidak bisa berbeda.
// Bawaannya empat item pertama. Owner menandai `tab` karena Kelola Akun lebih jarang dipakai daripada Berita Acara.
export function getTabBarItems(groups) {
  const items = groups.filter((group) => group.id !== 'platform').flatMap((group) => group.items);
  const marked = items.filter((item) => item.tab);
  return (marked.length ? marked : items).slice(0, TAB_BAR_LIMIT);
}

export function findActiveNavItem(items, pathname, search = '') {
  const currentTab = new URLSearchParams(search).get('tab');
  const samePath = items.filter((item) => pathOf(item) === pathname);
  const tab = currentTab || DEFAULT_HUB_TABS[pathname];
  return samePath.find((item) => tab && tabOf(item) === tab)
    || samePath.find((item) => !tabOf(item))
    || null;
}

// Penanda yang dipakai tur panduan untuk menyorot menu (data-tour="nav-*" / "mob-*").
export function getNavTourSlug(toPath = '') {
  const s = String(toPath || '').toLowerCase();
  if (s.includes('daily-inventory')) return 'daily-inventory';
  if (s.includes('olah-bahan') || s.includes('simple-prep')) return 'olah-bahan';
  if (s.includes('tab=supplier')) return 'marketlist';
  if (s.includes('tab=rekap')) return 'pembelian';
  if (s.includes('procurement') || s.includes('invoicing')) return 'invoicing';
  if (s.includes('transfer')) return 'transfer';
  if (s.includes('pricing-cogs')) return 'pricing-cogs';
  if (s.includes('so-glass-tool')) return 'so-glass-tool';
  if (s.includes('opname-assets')) return 'opname-assets';
  if (s.includes('cost-control') || s.includes('cost-report')) return 'cost-control';
  if (s.includes('berita-acara')) return 'berita-acara';
  if (s.includes('tab=stock-ledger')) return 'stock-ledger';
  if (s.includes('tab=admin') || s.includes('/sistem')) return 'admin';
  return 'dashboard';
}

const OWNER_ROLES = ['Admin / Owner', 'Owner', 'Admin'];

// Fitur paket yang dibutuhkan sebuah tautan menu (TP-4). Satu aturan berdasarkan tujuan tautan, supaya item menu baru
// yang menuju Mutasi Gudang atau PO otomatis ikut tersembunyi bila paket tidak memuat fiturnya.
export function planFeatureForPath(to = '') {
  const path = String(to);
  if (/\/transfer(\?|$)/.test(path)) return 'central_ibt';
  if (/\/procurement\?tab=invoicing(&|$)/.test(path)) return 'po_flow';
  return null;
}

export function withoutHiddenFeatures(groups, hiddenFeatures) {
  if (!hiddenFeatures.length) return groups;
  return groups
    .map((group) => ({ ...group, items: group.items.filter((item) => !hiddenFeatures.includes(planFeatureForPath(item.to))) }))
    .filter((group) => group.items.length > 0);
}

/**
 * Single Source of Truth untuk seluruh menu Barventis: sidebar desktop, sidebar ponsel, dan footer ponsel.
 * Satu tujuan memakai satu nama; label yang tampil di footer maksimal 13 karakter agar muat di layar 360 px.
 * hiddenFeatures (TP-4): daftar fitur paket yang tidak dimiliki tenant (mis. ['central_ibt']); tautan yang butuh fitur itu
 * tidak ditampilkan. Kosong (bawaan) berarti semua menu tampil. Server tetap menolak pemakaian fitur, ini hanya merapikan menu.
 */
export function getSidebarGroupsForRole({
  role = '',
  isHeadBarUser = false,
  isSuperAdmin = false,
  isTenant = true,
  basePath = '/dashboard',
  canAccessSettings = false,
  hiddenFeatures = []
}) {
  return withoutHiddenFeatures(buildSidebarGroups({
    role, isHeadBarUser, isSuperAdmin, isTenant, basePath, canAccessSettings
  }), hiddenFeatures || []);
}

function buildSidebarGroups({ role, isHeadBarUser, isSuperAdmin, isTenant, basePath, canAccessSettings }) {
  const groups = [];

  if (isSuperAdmin) {
    groups.push({
      id: 'platform',
      title: 'Platform',
      items: [
        {
          to: '/superadmin',
          exact: true,
          label: 'Kelola Tenant',
          subtitle: 'Kelola database dan lisensi resto',
          icon: Building2
        },
        {
          to: '/superadmin/reset-approvals',
          label: 'Persetujuan Reset',
          subtitle: 'Setujui atau tolak permintaan reset data tenant',
          icon: ShieldAlert
        },
        {
          to: '/superadmin/logs',
          label: 'Log Audit Sistem',
          subtitle: 'Jejak tindakan lintas tenant',
          icon: ScrollText
        },
        {
          to: '/superadmin/templates',
          label: 'Template POS',
          subtitle: 'Pemetaan kolom Excel POS',
          icon: FileSpreadsheet
        }
      ]
    });
  }

  if (!isTenant) return groups;

  // HEAD BAR (BSD / Kasuna, masing-masing terkunci ke cabangnya sendiri)
  if (role === 'Bar' && isHeadBarUser) {
    groups.push(
      {
        id: 'headbar-harian',
        title: 'Kerja Harian',
        items: [
          { to: basePath, exact: true, label: 'Beranda', subtitle: 'Ringkasan stok dan aktivitas hari ini', icon: LayoutDashboard },
          { to: `${basePath}/daily-inventory`, label: 'Stok Harian', subtitle: 'Stok akhir shift bahan dan beer', icon: ClipboardCheck },
          { to: `${basePath}/olah-bahan`, label: 'Olah Bahan', subtitle: 'Produksi sirup, potong buah dan cutting portion', icon: Scissors },
          { to: `${basePath}/procurement?tab=invoicing`, label: 'PO Cabang', subtitle: 'Ajukan PO, ACC Central dan terima barang', icon: ShoppingBag },
          { to: `${basePath}/transfer`, label: 'Mutasi Gudang', subtitle: 'Minta atau terima barang dari Central (Rp 0)', icon: Truck },
          { to: `${basePath}/sistem?tab=stock-ledger&loc=CENTRAL`, label: 'Stock Ledger', subtitle: 'Lihat stok cabang dan gudang Central', icon: PackageCheck }
        ]
      },
      {
        id: 'headbar-bulanan',
        title: 'Opname & Laporan',
        items: [
          { to: `${basePath}/opname-assets`, label: 'Stock Opname', subtitle: 'Hitung fisik bahan Resto dan Central', icon: PackageCheck },
          { to: `${basePath}/excel-so-glass-tool`, label: 'Gelas & Alat Bar', subtitle: 'Stok gelas, alat bar dan catat pecah', icon: GlassWater },
          { to: `${basePath}/pricing-cogs`, label: 'COGS & Menu Pricing', subtitle: 'Resep minuman dan harga jual', icon: BookOpen },
          { to: `${basePath}/pos-upload`, label: 'Upload Penjualan ESB', subtitle: 'Unggah file penjualan ESB untuk banding COGS', icon: BarChart3 },
          { to: `${basePath}/excel-cost-control`, label: 'Cost Control', subtitle: 'Cek selisih ESB vs aktual dan isi catatan', icon: BarChart3 },
          { to: `${basePath}/excel-berita-acara`, label: 'Berita Acara', subtitle: 'Ajukan dan cetak Berita Acara waste/pecah', icon: FileCheck2 },
          // Tab Akses & Toko tidak terbuka untuk Head Bar nyata (role=Bar, sub_role=HEAD_BAR): tautan ini
          // dulu berujung pada halaman yang hanya memuat Buku Stok (F-12). Tampil hanya bila akses benar-benar ada.
          ...(canAccessSettings
            ? [{ to: `${basePath}/sistem?tab=config`, label: 'Pengaturan', subtitle: 'Kelola cabang, staf, logo PDF dan overhead', icon: Settings }]
            : [])
        ]
      }
    );
    return groups;
  }

  // REKAN BAR
  if (role === 'Bar' && !isHeadBarUser) {
    groups.push({
      id: 'rekanbar-ops',
      title: 'Kerja Harian',
      items: [
        { to: basePath, exact: true, label: 'Beranda', subtitle: 'Ringkasan aktivitas bar hari ini', icon: LayoutDashboard },
        { to: `${basePath}/daily-inventory`, label: 'Stok Harian', subtitle: 'Catat stok harian bahan dan beer', icon: ClipboardCheck },
        { to: `${basePath}/olah-bahan`, label: 'Olah Bahan', subtitle: 'Produksi sirup dan urgent cutting portion', icon: Scissors },
        { to: `${basePath}/procurement?tab=invoicing`, label: 'PO Cabang', subtitle: 'Pantau PO cabang dan terima barang', icon: ShoppingBag },
        { to: `${basePath}/transfer`, label: 'Penerimaan Barang', subtitle: 'Terima dan lihat riwayat kiriman Central', icon: Truck }
      ]
    });
    return groups;
  }

  const singleGroupByRole = {
    Kitchen: {
      id: 'kitchen-ops',
      title: 'Divisi Kitchen',
      items: [
        { to: basePath, exact: true, label: 'Beranda', subtitle: 'Ringkasan stok dapur hari ini', icon: LayoutDashboard },
        { to: `${basePath}/daily-inventory`, label: 'Stok Harian', subtitle: 'Pemakaian harian bahan dapur', icon: ClipboardCheck },
        { to: `${basePath}/olah-bahan`, label: 'Olah Bahan', subtitle: 'Potongan daging, ikan dan sayur', icon: Scissors },
        { to: `${basePath}/procurement?tab=invoicing`, label: 'PO Cabang', subtitle: 'Ajukan PO dapur dan terima barang', icon: ShoppingBag },
        { to: `${basePath}/opname-assets`, label: 'Stock Opname', subtitle: 'Hitung fisik stok dapur', icon: PackageCheck },
        { to: `${basePath}/transfer`, label: 'Mutasi Gudang', subtitle: 'Minta bahan dari Central ke dapur', icon: Truck },
        { to: `${basePath}/pricing-cogs?tab=cogs-all`, label: 'Resep Dapur', subtitle: 'Resep masakan dan modal bahan', icon: BookOpen }
      ]
    },
    Service: {
      id: 'service-ops',
      title: 'Divisi Service',
      items: [
        { to: basePath, exact: true, label: 'Beranda', subtitle: 'Ringkasan area floor dan alat', icon: LayoutDashboard },
        { to: `${basePath}/excel-so-glass-tool`, label: 'Gelas & Alat', subtitle: 'Stok gelas, alat dan catat pecah', icon: GlassWater },
        { to: `${basePath}/daily-inventory`, label: 'Stok Harian', subtitle: 'Pemakaian tisu, cup dan kemasan', icon: ClipboardCheck },
        { to: `${basePath}/procurement?tab=invoicing`, label: 'PO Cabang', subtitle: 'Ajukan pembelian alat dan terima barang', icon: ShoppingBag }
      ]
    },
    Central: {
      id: 'central-ops',
      title: 'Gudang Central',
      items: [
        { to: basePath, exact: true, label: 'Beranda', subtitle: 'Arus barang masuk dan keluar gudang', icon: LayoutDashboard },
        { to: `${basePath}/transfer`, label: 'Kirim Stok', subtitle: 'Kirim stok dari Central ke cabang tujuan', icon: Truck },
        { to: `${basePath}/procurement?tab=invoicing`, label: 'PO Central', subtitle: 'Ajukan PO grosir dan terima barang', icon: ShoppingBag },
        { to: `${basePath}/sistem?tab=stock-ledger`, label: 'Stok Gudang', subtitle: 'Sisa stok Central dan seluruh cabang', icon: PackageCheck }
      ]
    },
    Purchasing: {
      id: 'purchasing-ops',
      title: 'Purchasing & PO',
      items: [
        { to: basePath, exact: true, label: 'Beranda', subtitle: 'Total belanja dan status PO bulan ini', icon: LayoutDashboard },
        { to: `${basePath}/procurement?tab=invoicing`, label: 'Daftar PO', subtitle: 'Buat PO baru, proses dan terima barang', icon: ShoppingBag },
        { to: `${basePath}/procurement?tab=supplier`, label: 'Supplier', subtitle: 'Daftar supplier dan perbandingan harga', icon: Building2 },
        { to: `${basePath}/procurement?tab=rekap`, label: 'Rekap', subtitle: 'Rekap belanja Tgl 1-31, tempo dan Petty Cash', icon: Receipt },
        { to: `${basePath}/sistem?tab=stock-ledger`, label: 'Stok Cabang', subtitle: 'Lihat stok BSD, Kasuna dan Central (Baca Saja)', icon: PackageCheck }
      ]
    },
    Kasir: {
      id: 'kasir-ops',
      title: 'Layanan',
      items: [
        { to: basePath, exact: true, label: 'Beranda', subtitle: 'Ringkasan harian', icon: LayoutDashboard },
        { to: `${basePath}/daily-inventory?tab=waste`, label: 'Lapor Rusak', subtitle: 'Catat barang pecah atau rusak', icon: AlertCircle }
      ]
    }
  };

  if (singleGroupByRole[role]) {
    groups.push(singleGroupByRole[role]);
    return groups;
  }

  // Default: Owner Executive Mode (v7.0 — 4 Menu Minimalis: Data, Analisis, Pantauan Read-Only, & Konfirmasi BA)
  groups.push({
    id: 'owner-executive',
    title: 'Ringkasan Bisnis',
    items: [
      { to: basePath, exact: true, tab: true, label: 'Beranda', subtitle: 'Keuntungan vs pengeluaran & ringkasan bisnis', icon: LayoutDashboard },
      { to: `${basePath}/cost-report`, tab: true, label: 'Cost Control', subtitle: 'ESB vs aktual & catatan selisih Head Bar', icon: BarChart3 },
      ...(OWNER_ROLES.includes(role) ? [{ to: `${basePath}/kelola-akun`, label: 'Kelola Akun', subtitle: 'Undangan dan penugasan akun operasional', icon: Users }] : []),
      ...(OWNER_ROLES.includes(role) ? [{ to: `${basePath}/langganan`, label: 'Langganan', subtitle: 'Paket, masa berlaku, dan pemakaian batas', icon: CreditCard }] : []),
      { to: `${basePath}/pantauan`, tab: true, label: 'Pantauan', subtitle: 'Stok, PO, mutasi & olah bahan (baca saja)', icon: PackageCheck },
      { to: `${basePath}/excel-berita-acara`, tab: true, label: 'Berita Acara', subtitle: 'Konfirmasi waste/breakage & arsip PDF', icon: FileCheck2 }
    ]
  });

  return groups;
}
