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
  Tag,
  FileSpreadsheet,
  ScrollText,
  ShieldAlert,
  CreditCard
} from 'lucide-react';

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
 * Single Source of Truth untuk seluruh menu sidebar Barventis (Desktop & Mobile).
 * Icon semantik sesuai fungsi, bahasa singkat, humanis, dan bebas em-dash.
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
          { to: basePath, exact: true, label: 'Dashboard', subtitle: 'Ringkasan stok dan aktivitas hari ini', icon: LayoutDashboard },
          { to: `${basePath}/daily-inventory`, label: 'Daily Inventory', subtitle: 'Stok akhir shift bahan dan beer', icon: ClipboardCheck },
          { to: `${basePath}/olah-bahan`, label: 'Olah Bahan', subtitle: 'Produksi sirup, potong buah dan cutting portion', icon: Scissors },
          { to: `${basePath}/procurement?tab=invoicing`, label: 'Permintaan PO', subtitle: 'Ajukan PO, ACC Central dan terima barang', icon: ShoppingBag },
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
        { to: basePath, exact: true, label: 'Dashboard Bar', subtitle: 'Ringkasan aktivitas bar hari ini', icon: LayoutDashboard },
        { to: `${basePath}/daily-inventory`, label: 'Daily Inventory', subtitle: 'Catat stok harian bahan dan beer', icon: ClipboardCheck },
        { to: `${basePath}/olah-bahan`, label: 'Olah Bahan', subtitle: 'Produksi sirup dan urgent cutting portion', icon: Scissors },
        { to: `${basePath}/procurement?tab=invoicing`, label: 'Permintaan PO', subtitle: 'Pantau PO cabang dan terima barang', icon: ShoppingBag },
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
        { to: basePath, exact: true, label: 'Dashboard Kitchen', subtitle: 'Ringkasan stok dapur hari ini', icon: LayoutDashboard },
        { to: `${basePath}/daily-inventory`, label: 'Stok Harian', subtitle: 'Pemakaian harian bahan dapur', icon: ClipboardCheck },
        { to: `${basePath}/olah-bahan`, label: 'Prep & Potong', subtitle: 'Potongan daging, ikan dan sayur', icon: Scissors },
        { to: `${basePath}/procurement?tab=invoicing`, label: 'Permintaan PO', subtitle: 'Ajukan PO dapur dan terima barang', icon: ShoppingBag },
        { to: `${basePath}/opname-assets`, label: 'Stock Opname', subtitle: 'Hitung fisik stok dapur', icon: PackageCheck },
        { to: `${basePath}/transfer`, label: 'Mutasi Gudang', subtitle: 'Minta bahan dari Central ke dapur', icon: Truck },
        { to: `${basePath}/pricing-cogs?tab=cogs-all`, label: 'Resep Dapur', subtitle: 'Resep masakan dan modal bahan', icon: BookOpen }
      ]
    },
    Service: {
      id: 'service-ops',
      title: 'Divisi Service',
      items: [
        { to: basePath, exact: true, label: 'Dashboard Service', subtitle: 'Ringkasan area floor dan alat', icon: LayoutDashboard },
        { to: `${basePath}/excel-so-glass-tool`, label: 'Gelas & Alat', subtitle: 'Stok gelas, alat dan catat pecah', icon: GlassWater },
        { to: `${basePath}/daily-inventory`, label: 'Stok Harian', subtitle: 'Pemakaian tisu, cup dan kemasan', icon: ClipboardCheck },
        { to: `${basePath}/procurement?tab=invoicing`, label: 'Permintaan PO', subtitle: 'Ajukan pembelian alat dan terima barang', icon: ShoppingBag }
      ]
    },
    Central: {
      id: 'central-ops',
      title: 'Gudang Central',
      items: [
        { to: basePath, exact: true, label: 'Dashboard Central', subtitle: 'Arus barang masuk dan keluar gudang', icon: LayoutDashboard },
        { to: `${basePath}/transfer`, label: 'Kirim ke Cabang', subtitle: 'Kirim stok dari Central ke cabang tujuan', icon: Truck },
        { to: `${basePath}/procurement?tab=invoicing`, label: 'PO Central', subtitle: 'Ajukan PO grosir dan terima barang', icon: ShoppingBag },
        { to: `${basePath}/sistem?tab=stock-ledger`, label: 'Cek Stok Gudang', subtitle: 'Sisa stok Central dan seluruh cabang', icon: PackageCheck }
      ]
    },
    Purchasing: {
      id: 'purchasing-ops',
      title: 'Purchasing & PO',
      items: [
        { to: `${basePath}/procurement?tab=invoicing`, label: 'Daftar & Buat PO', subtitle: 'Buat PO baru, proses dan terima barang', icon: ShoppingBag },
        { to: basePath, exact: true, label: 'Ringkasan PO', subtitle: 'Total belanja dan status PO bulan ini', icon: LayoutDashboard },
        { to: `${basePath}/procurement?tab=supplier`, label: 'Bandingkan Harga', subtitle: 'Perbandingan harga antar supplier', icon: Tag },
        { to: `${basePath}/procurement?tab=rekap`, label: 'Supplier & Rekap', subtitle: 'Daftar supplier, rekap Tgl 1-31 dan Petty Cash', icon: Building2 },
        { to: `${basePath}/sistem?tab=stock-ledger`, label: 'Pantau Stok Cabang', subtitle: 'Lihat stok BSD, Kasuna dan Central (Baca Saja)', icon: PackageCheck }
      ]
    },
    Kasir: {
      id: 'kasir-ops',
      title: 'Layanan',
      items: [
        { to: basePath, exact: true, label: 'Dashboard', subtitle: 'Ringkasan harian', icon: LayoutDashboard },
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
      { to: basePath, exact: true, label: 'Dashboard', subtitle: 'Keuntungan vs pengeluaran & ringkasan bisnis', icon: LayoutDashboard },
      { to: `${basePath}/cost-report`, label: 'Cost Control', subtitle: 'ESB vs aktual & catatan selisih Head Bar', icon: BarChart3 },
      ...(OWNER_ROLES.includes(role) ? [{ to: `${basePath}/kelola-akun`, label: 'Kelola Akun', subtitle: 'Undangan dan penugasan akun operasional', icon: Users }] : []),
      ...(OWNER_ROLES.includes(role) ? [{ to: `${basePath}/langganan`, label: 'Langganan', subtitle: 'Paket, masa berlaku, dan pemakaian batas', icon: CreditCard }] : []),
      { to: `${basePath}/pantauan`, label: 'Pantauan', subtitle: 'Stok, PO, mutasi & olah bahan (baca saja)', icon: PackageCheck },
      { to: `${basePath}/excel-berita-acara`, label: 'Berita Acara', subtitle: 'Konfirmasi waste/breakage & arsip PDF', icon: FileCheck2 }
    ]
  });

  return groups;
}
