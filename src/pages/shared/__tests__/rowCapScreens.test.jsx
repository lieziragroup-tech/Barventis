// @vitest-environment jsdom
// Layar yang membaca database langsung, dengan tiruan server yang memotong di 1.000 baris.
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import UsageRecap from '../UsageRecap';
import BeritaAcaraMonthly from '../BeritaAcaraMonthly';
import SuperAdminPanel from '../../superadmin/SuperAdminPanel';
import { todayWIB } from '../../../services/api';
import { createCappedSupabase } from '../../../services/__tests__/helpers/cappedSupabase';

const TENANT = 'tenant-1';
const many = (n, make) => Array.from({ length: n }, (_, i) => make(i + 1));

const db = vi.hoisted(() => ({ client: null, role: 'Admin / Owner' }));
vi.mock('../../../lib/supabase', () => ({
  supabase: {
    from: (...args) => db.client.from(...args),
    unscopedFrom: (...args) => db.client.unscopedFrom(...args),
    rpc: (...args) => db.client.rpc(...args),
    get auth() { return db.client.auth; },
    get storage() { return db.client.storage; },
  },
  isAdminRole: (role) => role === 'Admin / Owner',
}));
vi.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({ activeUser: { id: 'user-1', tenant_id: 'tenant-1', role: db.role, name: 'Pemilik' }, tenantName: 'Resto Contoh' }),
}));
vi.mock('../../../contexts/DataContext', () => ({
  useData: () => ({ activeBranchId: 'b1', stock: [], branches: [] }),
}));
vi.mock('../../../contexts/ToastContext', () => ({ useToast: () => ({ showToast: () => {} }) }));

const owner = { id: 'user-1', tenant_id: TENANT, branch_id: null, role: 'Admin / Owner' };
const useData = (tables) => { db.client = createCappedSupabase({ tables: { users: [owner], ...tables } }); };
const flour = { id: 1, tenant_id: TENANT, branch_id: 'b1', name: 'Tepung', is_active: true, unit: 'pcs', category: 'DRY', price: 100 };

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
  HTMLDialogElement.prototype.close = function close() { this.open = false; };
});
afterEach(() => { cleanup(); localStorage.clear(); db.role = 'Admin / Owner'; });

it('Rekap Pemakaian menjumlahkan semua baris EOD', async () => {
  const date = todayWIB();
  useData({
    materials: [flour],
    daily_inventories: [{ id: 1, tenant_id: TENANT, branch_id: 'b1', location: 'RESTO', status: 'closed', date }],
    daily_inventory_items: many(1500, i => ({ id: i, tenant_id: TENANT, branch_id: 'b1', inventory_id: 1, material_id: 1, out_qty: 1, in_qty: 0, waste_qty: 0 })),
  });
  render(<UsageRecap />);
  await waitFor(() => expect(screen.getByText('TOTAL (1 bahan)').closest('tr').textContent).toContain('1.500'));
});

it('Berita Acara menjumlahkan semua baris waste dari Daily Inventory', async () => {
  const date = `${todayWIB().slice(0, 7)}-01`;
  useData({
    daily_inventory_items: many(1500, i => ({
      id: i, tenant_id: TENANT, branch_id: 'b1', material_id: 1, waste_qty: 1, unit_cost_snapshot: 100,
      daily_inventories: { date, branch_id: 'b1', location: 'RESTO' }, 'daily_inventories.date': date,
      materials: { name: 'Tepung', unit: 'pcs', price: 100 },
    })),
  });
  db.role = 'Head Bar';
  render(<BeritaAcaraMonthly />);
  await waitFor(() => expect(document.body.innerHTML).toContain('1500 pcs'));
});

it('panel Superadmin menghitung semua bahan', async () => {
  useData({
    tenants: [{ id: TENANT, name: 'contoh', company_name: 'Resto Contoh', status: 'active', created_at: '2026-01-01T00:00:00Z' }],
    materials: many(1500, i => ({ id: i, tenant_id: TENANT })),
  });
  render(<SuperAdminPanel tab="tenants" activeUser={{ role: 'Super Admin' }} />);
  await waitFor(() => expect(screen.getAllByText('1500').length).toBeGreaterThan(0));
});
