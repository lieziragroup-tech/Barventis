import { describe, it, expect } from 'vitest';
import { resolveSystemAdminTabs } from '../SystemAdminHub';

const keys = (user) => resolveSystemAdminTabs(user).visibleTabs.map((t) => t.key);

describe('resolveSystemAdminTabs — F-11 Owner bisa mengelola cabang', () => {
  it('Owner mendapat tab Cabang, bukan panel penuh Akses & Toko', () => {
    for (const role of ['Owner', 'Admin / Owner']) {
      const result = keys({ role });
      expect(result).toContain('branches');
      expect(result).not.toContain('config');
      expect(result).toContain('audit-backup');
    }
  });

  it('Super Admin / Head Bar tradisional memakai panel penuh (sudah memuat Cabang), tanpa tab ganda', () => {
    expect(keys({ role: 'Super Admin' })).toEqual(['stock-ledger', 'config', 'audit-backup']);
    expect(keys({ role: 'Bar', sub_role: 'Head Bar' })).toEqual(['stock-ledger', 'config', 'audit-backup']);
  });

  it('peran operasional lain tidak melihat tab Cabang maupun Akses & Toko', () => {
    for (const role of ['Bar', 'Purchasing', 'Central', 'Kasir']) {
      const result = keys({ role });
      expect(result).toEqual(['stock-ledger']);
    }
  });

  it('Owner tetap bisa melihat audit, peran lain tidak', () => {
    expect(resolveSystemAdminTabs({ role: 'Owner' }).canViewAudit).toBe(true);
    expect(resolveSystemAdminTabs({ role: 'Purchasing' }).canViewAudit).toBe(false);
  });
});
