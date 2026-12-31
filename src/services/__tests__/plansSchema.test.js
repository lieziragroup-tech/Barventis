import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// TP-1 / FR-P1, FR-P2, FR-P9, FR-P10: katalog paket, langganan, buku pembayaran, saklar penegakan.
// Perilaku SQL diuji di supabase/tests/plans-schema/run.sh (PostgreSQL lokal, 99 asersi, 12 mutasi);
// tes ini menjaga isi migrasi dan rollback supaya tidak bergeser diam-diam.
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');

const stamp = '20261227000000';
const migration = read(`supabase/migrations/${stamp}_plans_catalog_and_subscriptions.sql`);
const rollback = read(`supabase/rollback/${stamp}_rollback_plans_catalog_and_subscriptions.sql`);
const TABLES = ['subscription_plans', 'tenant_subscriptions', 'subscription_payments', 'plan_settings'];
const INTERNAL_FUNCTIONS = [
  'bv2_subscription_payments_guard()',
  'bv2_plan_enforcement_enabled()',
  'bv2_plan_usage(uuid, text)',
  'bv2_tenant_effective_state(uuid)',
  'bv2_tenant_limits(uuid)',
];

const seedRow = (code) => {
  const line = migration.split('\n').find((l) => l.trimStart().startsWith(`('${code}',`));
  expect(line, `baris seed ${code}`).toBeTruthy();
  return line;
};

describe('TP-1: katalog paket dan matriks batas (PRD bagian 3)', () => {
  it('UMKM: Rp50.000, 1 cabang, 3 akun, 100 resep, 300 bahan, 150 order per hari, tanpa Central/IBT/PO', () => {
    expect(seedRow('UMKM')).toContain("('UMKM',   'UMKM',   10, 50000,  true, 1, 3,  100, 300,  150,  10, '{\"central_ibt\": false, \"po_flow\": false}'::jsonb)");
  });

  it('RESTO: Rp199.000, 3 cabang, 15 akun, 500 resep, 1.500 bahan, 1.500 order per hari, Central/IBT/PO menyala', () => {
    expect(seedRow('RESTO')).toContain("('RESTO',  'Resto',  20, 199000, true, 3, 15, 500, 1500, 1500, 10, '{\"central_ibt\": true, \"po_flow\": true}'::jsonb)");
  });

  it('CUSTOM: tanpa harga publik dan tanpa batas (NULL), fitur penuh', () => {
    expect(seedRow('CUSTOM')).toContain("('CUSTOM', 'Custom', 30, NULL,   true, NULL, NULL, NULL, NULL, NULL, 10, '{\"central_ibt\": true, \"po_flow\": true}'::jsonb)");
  });

  it('kunci override dibatasi ke kolom batas yang dikenal dan harus berupa objek JSON', () => {
    expect(migration).toContain("jsonb_typeof(limit_overrides) = 'object'");
    expect(migration).toContain("ARRAY['max_branches','max_active_users','max_recipes','max_materials','max_pos_orders_per_day','pos_soft_buffer_pct','features']");
  });
});

describe('TP-1: hak akses (pelajaran S-1 dan PX-16)', () => {
  it('semua tabel baru di-REVOKE dari PUBLIC, anon, authenticated lalu hanya diberi SELECT', () => {
    const revoke = migration.match(/REVOKE ALL ON ([\s\S]*?)\s+FROM PUBLIC, anon, authenticated;/);
    expect(revoke).toBeTruthy();
    const grant = migration.match(/GRANT SELECT ON ([\s\S]*?)\s+TO authenticated;/);
    expect(grant).toBeTruthy();
    for (const table of TABLES) {
      expect(revoke[1]).toContain(`public.${table}`);
      expect(grant[1]).toContain(`public.${table}`);
    }
  });

  it('tidak ada GRANT tulis (INSERT, UPDATE, DELETE, TRUNCATE, ALL) ke authenticated atau anon pada tabel', () => {
    expect(migration).not.toMatch(/GRANT\s+[^;]*\b(INSERT|UPDATE|DELETE|TRUNCATE|ALL)\b[^;]*\s+ON\s+(TABLE\s+)?public\.[^;]*\bTO\b[^;]*\b(authenticated|anon|PUBLIC)\b/i);
    expect(migration).not.toMatch(/GRANT\s+[^;]*\bON\s+ALL TABLES/i);
  });

  it('RLS aktif pada keempat tabel dan setiap tabel punya kebijakan SELECT saja', () => {
    for (const table of TABLES) expect(migration).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`);
    expect(migration).not.toMatch(/CREATE POLICY[^;]*\bFOR\s+(INSERT|UPDATE|DELETE|ALL)\b/i);
    expect((migration.match(/CREATE POLICY/g) || []).length).toBe(4);
  });

  it('fungsi bantu internal dicabut dari PUBLIC, anon, authenticated; hanya get_my_entitlements_v1 diberikan ke authenticated', () => {
    const revoke = migration.match(/REVOKE ALL ON FUNCTION([\s\S]*?)FROM PUBLIC, anon, authenticated;/);
    expect(revoke).toBeTruthy();
    for (const fn of [...INTERNAL_FUNCTIONS, 'get_my_entitlements_v1()']) expect(revoke[1]).toContain(`public.${fn}`);
    const executeGrants = migration.match(/GRANT EXECUTE ON FUNCTION[^;]*;/g) || [];
    expect(executeGrants).toEqual(['GRANT EXECUTE ON FUNCTION public.get_my_entitlements_v1() TO authenticated;']);
  });

  it('setiap fungsi SECURITY DEFINER menetapkan search_path', () => {
    const functions = migration.split('CREATE OR REPLACE FUNCTION').slice(1).map((chunk) => chunk.slice(0, chunk.indexOf('AS $function$')));
    expect(functions).toHaveLength(INTERNAL_FUNCTIONS.length + 1);
    for (const head of functions.filter((h) => /SECURITY DEFINER/.test(h))) {
      expect(head).toMatch(/SET search_path TO 'public', 'pg_temp'/);
    }
  });
});

describe('TP-1: netral terhadap perilaku yang ada', () => {
  it('tidak menyentuh tabel lama: tanpa UPDATE/ALTER/DELETE pada tenants dan tanpa trigger selain pelindung buku pembayaran', () => {
    expect(migration).not.toMatch(/UPDATE\s+public\.tenants/i);
    expect(migration).not.toMatch(/ALTER\s+TABLE\s+public\.(tenants|users|branches|recipes|materials|pos_orders)\b/i);
    expect(migration).not.toMatch(/DELETE\s+FROM/i);
    const triggers = migration.match(/CREATE TRIGGER \w+/g) || [];
    expect(triggers).toEqual(['CREATE TRIGGER bv2_subscription_payments_guard_trg']);
  });

  it('pelindung buku pembayaran hanya BEFORE UPDATE, agar jalur hapus tenant (DELETE per tenant_id) tetap jalan', () => {
    expect(migration).toMatch(/BEFORE UPDATE ON public\.subscription_payments\s+FOR EACH ROW EXECUTE FUNCTION public\.bv2_subscription_payments_guard\(\)/);
    expect(migration).not.toMatch(/BEFORE (UPDATE OR DELETE|DELETE)/i);
  });

  it('saklar penegakan di-seed false', () => {
    expect(migration).toMatch(/INSERT INTO public\.plan_settings \(key, value\) VALUES \('enforcement_enabled', 'false'::jsonb\) ON CONFLICT \(key\) DO NOTHING;/);
  });

  it('backfill: setiap tenant menjadi CUSTOM ACTIVE tanpa akhir periode, menyimpan plan_type lama, idempotent', () => {
    const backfill = migration.slice(migration.indexOf('INSERT INTO public.tenant_subscriptions'));
    expect(backfill).toContain("SELECT t.id, 'CUSTOM', 'ACTIVE', t.plan_type,");
    expect(backfill).toContain('FROM public.tenants t');
    expect(backfill).toContain('ON CONFLICT (tenant_id) DO NOTHING');
    expect(backfill).not.toContain('period_end');
  });

  it('semua DDL idempotent (IF NOT EXISTS atau OR REPLACE) supaya aman dijalankan dua kali', () => {
    for (const stmt of migration.match(/CREATE TABLE[^(]*/g) || []) expect(stmt).toContain('IF NOT EXISTS');
    expect(migration).toContain('CREATE INDEX IF NOT EXISTS');
    expect(migration).not.toMatch(/CREATE FUNCTION/);
  });

  it('manifes rilis memuat migrasi ini tepat sekali dan terurut (diterapkan ke hosted 28 Des 2026, versi hosted 20261228033210)', () => {
    const manifest = JSON.parse(read('public/barventis-release.json'));
    const listed = manifest.required_application_migrations;
    expect(listed.filter((v) => v === stamp)).toHaveLength(1);
    expect([...listed].sort()).toEqual(listed);
  });
});

describe('TP-1: rollback', () => {
  it('berhenti bila ada pembayaran atau langganan yang sudah berbeda dari hasil backfill', () => {
    expect(rollback).toContain('subscription_payments berisi data pembayaran');
    expect(rollback).toContain('sudah berbeda dari hasil backfill');
    expect(rollback.indexOf('RAISE EXCEPTION')).toBeLessThan(rollback.indexOf('DROP FUNCTION'));
  });

  it('menghapus semua objek baru, tabel acuan paket terakhir, dan tidak menyentuh tabel lama', () => {
    for (const table of TABLES) expect(rollback).toContain(`DROP TABLE IF EXISTS public.${table};`);
    for (const fn of [...INTERNAL_FUNCTIONS, 'get_my_entitlements_v1()']) expect(rollback).toContain(`DROP FUNCTION IF EXISTS public.${fn};`);
    const drops = [...rollback.matchAll(/DROP TABLE IF EXISTS public\.(\w+);/g)].map((m) => m[1]);
    expect(drops.at(-1)).toBe('subscription_plans');
    expect(drops.indexOf('subscription_payments')).toBeLessThan(drops.indexOf('subscription_plans'));
    expect(drops.indexOf('tenant_subscriptions')).toBeLessThan(drops.indexOf('subscription_plans'));
    expect(rollback).not.toMatch(/UPDATE\s+public\.tenants/i);
  });

  it('fungsi pelindung dihapus setelah tabel yang memakai trigger-nya', () => {
    expect(rollback.indexOf('DROP TABLE IF EXISTS public.subscription_payments;'))
      .toBeLessThan(rollback.indexOf('DROP FUNCTION IF EXISTS public.bv2_subscription_payments_guard();'));
  });
});
