import { describe, expect, it } from 'vitest';
import { getSidebarGroupsForRole, getTabBarItems, planFeatureForPath, withoutHiddenFeatures } from '../sidebarMenuConfig';

// TP-4 kriteria 2: menu Mutasi Gudang, Kirim ke Cabang, dan PO tidak tampil untuk paket tanpa fiturnya;
// "Langganan" hanya untuk Owner. Tanpa parameter hiddenFeatures semua menu tetap tampil (perilaku sebelum TP-4).
const base = { isSuperAdmin: false, isTenant: true, basePath: '/dashboard' };
const labels = (opts) => getSidebarGroupsForRole({ ...base, ...opts }).flatMap((g) => g.items).map((i) => i.label);
const targets = (opts) => getSidebarGroupsForRole({ ...base, ...opts }).flatMap((g) => g.items).map((i) => i.to);

const HEAD_BAR = { role: 'Bar', isHeadBarUser: true };
const REKAN_BAR = { role: 'Bar', isHeadBarUser: false };

describe('planFeatureForPath', () => {
  it('Mutasi Gudang butuh central_ibt; PO (tab invoicing) butuh po_flow; sisanya bebas', () => {
    expect(planFeatureForPath('/dashboard/transfer')).toBe('central_ibt');
    expect(planFeatureForPath('/superadmin/transfer')).toBe('central_ibt');
    expect(planFeatureForPath('/dashboard/procurement?tab=invoicing')).toBe('po_flow');
    expect(planFeatureForPath('/dashboard/procurement?tab=marketlist')).toBeNull();
    expect(planFeatureForPath('/dashboard/procurement?tab=pembelian')).toBeNull();
    expect(planFeatureForPath('/dashboard/procurement')).toBeNull();
    expect(planFeatureForPath('/dashboard/transfers-archive')).toBeNull();
    expect(planFeatureForPath('/dashboard/sistem?tab=stock-ledger')).toBeNull();
    expect(planFeatureForPath(undefined)).toBeNull();
  });
});

describe('gerbang menu per fitur paket', () => {
  it('tanpa hiddenFeatures semua menu tampil (kompatibel dengan sebelum TP-4)', () => {
    expect(labels(HEAD_BAR)).toEqual(expect.arrayContaining(['Pesanan', 'Barang dari Gudang']));
    expect(labels({ role: 'Central' })).toEqual(expect.arrayContaining(['Kirim Stok', 'PO Central']));
    expect(labels({ ...HEAD_BAR, hiddenFeatures: [] })).toEqual(labels(HEAD_BAR));
    expect(labels({ ...HEAD_BAR, hiddenFeatures: undefined })).toEqual(labels(HEAD_BAR));
    expect(labels({ ...HEAD_BAR, hiddenFeatures: null })).toEqual(labels(HEAD_BAR));
  });

  it('Head Bar tanpa central_ibt kehilangan Mutasi Gudang saja', () => {
    const l = labels({ ...HEAD_BAR, hiddenFeatures: ['central_ibt'] });
    expect(l).not.toContain('Barang dari Gudang');
    expect(l).toContain('Pesanan');
    expect(l).toContain('Stok Harian');
  });

  it('Head Bar tanpa po_flow kehilangan PO Cabang saja', () => {
    const l = labels({ ...HEAD_BAR, hiddenFeatures: ['po_flow'] });
    expect(l).not.toContain('Pesanan');
    expect(l).toContain('Barang dari Gudang');
  });

  it('paket UMKM (kedua fitur hilang): tidak ada tautan transfer maupun PO di peran mana pun', () => {
    const hiddenFeatures = ['central_ibt', 'po_flow'];
    for (const opts of [HEAD_BAR, REKAN_BAR, { role: 'Kitchen' }, { role: 'Service' }, { role: 'Central' }, { role: 'Purchasing' }, { role: 'Kasir' }, { role: 'Admin / Owner' }]) {
      const t = targets({ ...opts, hiddenFeatures });
      expect(t.some((to) => /\/transfer(\?|$)/.test(to)), `${opts.role} transfer`).toBe(false);
      expect(t.some((to) => to.includes('tab=invoicing')), `${opts.role} PO`).toBe(false);
    }
  });

  it('Central: Kirim Stok dan PO Central dapat disembunyikan sendiri-sendiri', () => {
    expect(labels({ role: 'Central', hiddenFeatures: ['central_ibt'] })).not.toContain('Kirim Stok');
    expect(labels({ role: 'Central', hiddenFeatures: ['central_ibt'] })).toContain('PO Central');
    expect(labels({ role: 'Central', hiddenFeatures: ['po_flow'] })).not.toContain('PO Central');
    expect(labels({ role: 'Central', hiddenFeatures: ['po_flow'] })).toContain('Kirim Stok');
  });

  it('Rekan Bar tanpa central_ibt kehilangan Penerimaan Barang; Kitchen kehilangan Mutasi Gudang', () => {
    expect(labels({ ...REKAN_BAR, hiddenFeatures: ['central_ibt'] })).not.toContain('Penerimaan Barang');
    expect(labels({ role: 'Kitchen', hiddenFeatures: ['central_ibt'] })).not.toContain('Barang dari Gudang');
  });

  it('Purchasing tanpa po_flow tetap punya menu non-PO (supplier, rekap, stok)', () => {
    expect(labels({ role: 'Purchasing' })).toContain('Daftar PO');
    const l = labels({ role: 'Purchasing', hiddenFeatures: ['po_flow'] });
    expect(l).not.toContain('Daftar PO');
    expect(l).toEqual(expect.arrayContaining(['Beranda', 'Supplier', 'Rekap', 'Stok Cabang']));
  });

  it('footer ponsel memakai menu yang sudah disaring, jadi tujuan yang disembunyikan tidak muncul di sana', () => {
    const footer = (hiddenFeatures) => getTabBarItems(getSidebarGroupsForRole({ ...base, role: 'Central', hiddenFeatures })).map((i) => i.label);
    expect(footer([])).toEqual(['Beranda', 'Kirim Stok', 'PO Central', 'Stok Gudang']);
    expect(footer(['central_ibt', 'po_flow'])).toEqual(['Beranda', 'Stok Gudang']);
  });

  it('Owner tidak punya tautan transfer atau PO, jadi tidak ada yang berubah untuknya', () => {
    expect(labels({ role: 'Admin / Owner', hiddenFeatures: ['central_ibt', 'po_flow'] })).toEqual(labels({ role: 'Admin / Owner' }));
  });

  it('grup yang menjadi kosong dibuang, grup lain utuh', () => {
    const groups = getSidebarGroupsForRole({ ...base, role: 'Kasir', hiddenFeatures: ['central_ibt', 'po_flow'] });
    expect(groups).toHaveLength(1);
    expect(groups[0].items).toHaveLength(2);
    expect(groups.every((g) => g.items.length > 0)).toBe(true);
  });

  it('withoutHiddenFeatures membuang grup yang seluruh itemnya tergerbang, dan tidak mengubah masukan', () => {
    const groups = [
      { id: 'a', title: 'A', items: [{ to: '/dashboard/transfer', label: 'T' }] },
      { id: 'b', title: 'B', items: [{ to: '/dashboard/transfer', label: 'T2' }, { to: '/dashboard', label: 'D' }] },
    ];
    const out = withoutHiddenFeatures(groups, ['central_ibt']);
    expect(out.map((g) => g.id)).toEqual(['b']);
    expect(out[0].items.map((i) => i.label)).toEqual(['D']);
    expect(groups[1].items).toHaveLength(2);
    expect(withoutHiddenFeatures(groups, [])).toBe(groups);
  });

  it('tidak memutasi hasil pemanggilan lain (tanpa efek samping antar panggilan)', () => {
    const before = labels(HEAD_BAR);
    labels({ ...HEAD_BAR, hiddenFeatures: ['central_ibt', 'po_flow'] });
    expect(labels(HEAD_BAR)).toEqual(before);
  });
});

describe('menu Langganan hanya untuk Owner', () => {
  it('Owner dan Admin melihat Langganan dengan tujuan /dashboard/langganan', () => {
    for (const role of ['Admin / Owner', 'Owner', 'Admin']) {
      const items = getSidebarGroupsForRole({ ...base, role }).flatMap((g) => g.items);
      const item = items.find((i) => i.label === 'Langganan');
      expect(item, role).toBeTruthy();
      expect(item.to).toBe('/dashboard/langganan');
    }
  });

  it('peran operasional dan Superadmin tidak melihat Langganan', () => {
    for (const opts of [HEAD_BAR, REKAN_BAR, { role: 'Kitchen' }, { role: 'Service' }, { role: 'Central' }, { role: 'Purchasing' }, { role: 'Kasir' }]) {
      expect(labels(opts), JSON.stringify(opts)).not.toContain('Langganan');
    }
    const superGroups = getSidebarGroupsForRole({ role: 'Super Admin', isSuperAdmin: true, isTenant: false, basePath: '/superadmin' });
    expect(superGroups.flatMap((g) => g.items).some((i) => i.label === 'Langganan')).toBe(false);
  });

  it('Langganan tidak pernah tersembunyi oleh gerbang fitur', () => {
    expect(labels({ role: 'Owner', hiddenFeatures: ['central_ibt', 'po_flow'] })).toContain('Langganan');
  });
});
