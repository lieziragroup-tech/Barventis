import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Building2, Receipt } from 'lucide-react';
import { findActiveNavItem, getSidebarGroupsForRole, getTabBarItems } from '../sidebarMenuConfig';

const srcDir = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const ROLES = {
  owner: { role: 'Admin / Owner' },
  headbar: { role: 'Bar', isHeadBarUser: true },
  rekanbar: { role: 'Bar' },
  central: { role: 'Central' },
  purchasing: { role: 'Purchasing' },
  kitchen: { role: 'Kitchen' },
  service: { role: 'Service' },
  kasir: { role: 'Kasir' },
};

const EXPECTED_TABS = {
  owner: ['Beranda', 'Biaya Bahan', 'Pantauan', 'Berita Acara'],
  headbar: ['Beranda', 'Stok Harian', 'Olah Bahan', 'Pesanan'],
  rekanbar: ['Beranda', 'Stok Harian', 'Olah Bahan', 'Pesanan'],
  central: ['Beranda', 'Kirim Stok', 'PO Central', 'Stok Gudang'],
  purchasing: ['Beranda', 'Daftar PO', 'Supplier', 'Rekap'],
  kitchen: ['Beranda', 'Stok Harian', 'Olah Bahan', 'Pesanan'],
  service: ['Beranda', 'Gelas & Alat', 'Stok Harian', 'Pesanan'],
  kasir: ['Beranda', 'Lapor Rusak'],
};

const groupsFor = (key) => getSidebarGroupsForRole(ROLES[key]);
const itemsFor = (key) => groupsFor(key).flatMap((group) => group.items);

describe('footer ponsel diambil dari menu sidebar', () => {
  it.each(Object.keys(EXPECTED_TABS))('%s: tujuan footer sesuai rancangan', (key) => {
    expect(getTabBarItems(groupsFor(key)).map((item) => item.label)).toEqual(EXPECTED_TABS[key]);
  });

  it.each(Object.keys(EXPECTED_TABS))('%s: setiap tujuan footer adalah item sidebar yang sama persis', (key) => {
    const groups = groupsFor(key);
    const sidebarItems = groups.flatMap((group) => group.items);
    for (const item of getTabBarItems(groups)) expect(sidebarItems).toContain(item);
  });

  it('ikon Supplier dan Rekap sama dengan ikon tabnya di halaman Pengadaan', () => {
    const [, , supplier, rekap] = getTabBarItems(groupsFor('purchasing'));
    expect(supplier.icon).toBe(Building2);
    expect(rekap.icon).toBe(Receipt);
  });

  // Slot footer 72 px di layar 360 px. "Rekap Belanja" (13) dan "Pesan Barang" (12, huruf lebar) terbukti
  // terpotong; jumlah huruf hanya pagar kasar, label baru tetap perlu diukur di layar.
  it('label footer maksimal 12 karakter supaya muat di layar 360 px', () => {
    for (const key of Object.keys(ROLES)) {
      for (const item of getTabBarItems(groupsFor(key))) expect(item.label.length).toBeLessThanOrEqual(12);
    }
  });

  it('Superadmin tanpa tenant tidak punya tujuan footer', () => {
    expect(getTabBarItems(getSidebarGroupsForRole({ isSuperAdmin: true, isTenant: false }))).toEqual([]);
  });
});

describe('menu yang aktif mengikuti halaman', () => {
  const active = (key, pathname, search = '') => findActiveNavItem(itemsFor(key), pathname, search)?.label ?? null;

  it.each([
    ['owner', '/dashboard', '', 'Beranda'],
    ['purchasing', '/dashboard/procurement', '?tab=rekap', 'Rekap'],
    ['purchasing', '/dashboard/procurement', '?tab=supplier', 'Supplier'],
    ['headbar', '/dashboard/procurement', '', 'Pesanan'],
    ['headbar', '/dashboard/daily-inventory', '?tab=waste', 'Stok Harian'],
    ['headbar', '/dashboard/opname-assets', '', 'Hitung Stok'],
    ['kasir', '/dashboard/daily-inventory', '?tab=waste', 'Lapor Rusak'],
  ])('%s di %s%s menandai %s', (key, pathname, search, label) => {
    expect(active(key, pathname, search)).toBe(label);
  });

  it('halaman di luar menu tidak menandai apa pun', () => {
    expect(active('owner', '/dashboard/olah-bahan')).toBeNull();
  });
});

describe('tautan tab Pengadaan', () => {
  const validTabs = [...readFileSync(join(srcDir, 'pages/shared/ProcurementHub.jsx'), 'utf8')
    .split('const ALL_TABS')[1].split('];')[0].matchAll(/key: '([a-z]+)'/g)].map((m) => m[1]);

  const sources = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === '__tests__') return [];
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.(js|jsx|ts|tsx)$/.test(entry.name) ? [path] : [];
  });

  it('setiap ?tab= yang ditautkan di kode memang ada', () => {
    const invalid = sources(srcDir).flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/procurement\?tab=([a-z_-]+)/g)]
        .filter((match) => !validTabs.includes(match[1]))
        .map((match) => `${file.slice(srcDir.length + 1)}: ${match[1]}`));
    expect(validTabs).toEqual(['invoicing', 'rekap', 'supplier']);
    expect(invalid).toEqual([]);
  });
});
