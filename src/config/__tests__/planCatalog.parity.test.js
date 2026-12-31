import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PLAN_CATALOG, formatPlanPrice, getPlan, planHighlights } from '../planCatalog.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const migration = readFileSync(
  resolve(root, 'supabase/migrations/20261227000000_plans_catalog_and_subscriptions.sql'),
  'utf8',
);

const value = (token) => (token === 'NULL' ? null : Number(token));

// Baris seed: ('CODE', 'Name', sort, price, public, branches, users, recipes, materials, pos, buffer, '{...}'::jsonb)
const seeded = [...migration.matchAll(
  /\('(UMKM|RESTO|CUSTOM)',\s*'([^']+)',\s*\d+,\s*(\d+|NULL),\s*(?:true|false),\s*(\d+|NULL),\s*(\d+|NULL),\s*(\d+|NULL),\s*(\d+|NULL),\s*(\d+|NULL),\s*(\d+),\s*'(\{[^']*\})'::jsonb\)/g,
)].map((m) => ({
  code: m[1],
  name: m[2],
  priceIdr: value(m[3]),
  limits: {
    max_branches: value(m[4]),
    max_active_users: value(m[5]),
    max_recipes: value(m[6]),
    max_materials: value(m[7]),
    max_pos_orders_per_day: value(m[8]),
    pos_soft_buffer_pct: value(m[9]),
  },
  features: JSON.parse(m[10]),
}));

describe('planCatalog sama dengan seed migrasi TP-1', () => {
  it('memuat tiga paket dalam urutan yang sama', () => {
    expect(seeded.map((plan) => plan.code)).toEqual(['UMKM', 'RESTO', 'CUSTOM']);
    expect(PLAN_CATALOG.map((plan) => plan.code)).toEqual(['UMKM', 'RESTO', 'CUSTOM']);
  });

  it.each(['UMKM', 'RESTO', 'CUSTOM'])('harga, batas, dan fitur %s identik', (code) => {
    expect(getPlan(code)).toEqual(seeded.find((plan) => plan.code === code));
  });
});

describe('format harga dan sorotan kartu', () => {
  it('menampilkan harga rupiah dan tidak memberi angka untuk Custom', () => {
    expect(PLAN_CATALOG.map(formatPlanPrice)).toEqual(['Rp50.000', 'Rp199.000', 'Sesuai kontrak']);
  });

  it('hanya paket berfitur yang menyebut Gudang Central dan Purchase Order', () => {
    const text = (code) => planHighlights(getPlan(code)).join(' | ');
    expect(text('UMKM')).not.toMatch(/Gudang Central|Purchase Order/);
    expect(text('RESTO')).toMatch(/Gudang Central/);
    expect(text('RESTO')).toMatch(/Purchase Order 7 tahap/);
    expect(text('RESTO')).toContain('500 resep menu');
    expect(text('RESTO')).toContain('1.500 bahan baku');
    expect(text('UMKM')).toContain('150 transaksi per hari');
  });

  it('berkas harga mati sudah dihapus', () => {
    expect(existsSync(resolve(root, 'src/data/landingCopy.js'))).toBe(false);
  });
});
