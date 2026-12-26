import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// T13 / FR-H1 / PX-16: pelindung kolom entitlement tabel tenants. Perilaku SQL diuji di
// supabase/tests/tenants-guard/run.sh (PostgreSQL lokal); tes ini menjaga isi migrasi dan kontrak klien.
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');

const migrationName = '20261226000000_guard_tenant_entitlement_columns.sql';
const migration = read(`supabase/migrations/${migrationName}`);
const rollback = read('supabase/rollback/20261226000000_rollback_guard_tenant_entitlement_columns.sql');
const PROTECTED = ['plan_type', 'pos_daily_limit', 'recipe_limit', 'status'];

const walk = (dir) => readdirSync(dir).flatMap((name) => {
  const full = join(dir, name);
  if (statSync(full).isDirectory()) return name === '__tests__' ? [] : walk(full);
  return /\.(jsx?|tsx?)$/.test(name) ? [full] : [];
});

describe('T13: pelindung kolom entitlement tenants', () => {
  it('migrasi tercatat sebagai migrasi terakhir pada manifes rilis', () => {
    const manifest = JSON.parse(read('public/barventis-release.json'));
    const listed = [...manifest.required_application_migrations].sort();
    expect(listed.at(-1)).toBe(migrationName.slice(0, 14));
    expect(listed.filter((v) => v === migrationName.slice(0, 14))).toHaveLength(1);
  });

  it('memasang trigger BEFORE UPDATE FOR EACH ROW pada public.tenants', () => {
    expect(migration).toMatch(/CREATE TRIGGER bv2_guard_tenant_entitlement_trg\s+BEFORE UPDATE ON public\.tenants\s+FOR EACH ROW EXECUTE FUNCTION public\.bv2_guard_tenant_entitlement\(\)/);
  });

  it('membandingkan tepat empat kolom entitlement dengan IS DISTINCT FROM', () => {
    const fn = migration.slice(migration.indexOf('CREATE OR REPLACE FUNCTION'), migration.indexOf('$function$;'));
    for (const col of PROTECTED) expect(fn).toContain(`NEW.${col} IS DISTINCT FROM OLD.${col}`);
    expect((fn.match(/IS DISTINCT FROM/g) || []).length).toBe(PROTECTED.length);
  });

  it('tidak menyentuh kolom pengaturan yang ditulis tenant', () => {
    const fn = migration.slice(migration.indexOf('CREATE OR REPLACE FUNCTION'), migration.indexOf('$function$;'));
    for (const col of ['company_name', 'overhead_pct', 'pos_tax_rate', 'pos_service_charge', 'pos_template_id', 'locked_until_month', 'locked_until_year', 'is_pos_enabled']) {
      expect(fn).not.toContain(col);
    }
  });

  it('meloloskan Superadmin, service_role, dan pemilik database; selain itu 42501', () => {
    expect(migration).toContain('public.is_super_admin()');
    expect(migration).toMatch(/current_user IN \('postgres', 'supabase_admin', 'service_role'\)/);
    expect(migration).toMatch(/USING ERRCODE = '42501'/);
  });

  it('tidak mencabut hak SELECT whatsapp_token (select(*) dipakai aplikasi) dan tidak mengubah kebijakan RLS', () => {
    expect(migration).not.toMatch(/^\s*(REVOKE|GRANT|ALTER TABLE|CREATE POLICY|DROP POLICY)/mi);
  });

  it('rollback menghapus trigger lalu fungsi', () => {
    expect(rollback).toMatch(/DROP TRIGGER IF EXISTS bv2_guard_tenant_entitlement_trg ON public\.tenants;/);
    expect(rollback).toMatch(/DROP FUNCTION IF EXISTS public\.bv2_guard_tenant_entitlement\(\);/);
    expect(rollback.indexOf('DROP TRIGGER')).toBeLessThan(rollback.indexOf('DROP FUNCTION'));
  });
});

describe('T13: kode klien tenant tidak menulis kolom entitlement', () => {
  it('buildTenantSettingsPayload tidak memuat kolom entitlement', () => {
    const api = read('src/services/api.js');
    const start = api.indexOf('function buildTenantSettingsPayload');
    const body = api.slice(start, api.indexOf('\n}\n', start));
    for (const col of PROTECTED) expect(body).not.toContain(col);
  });

  it('pemanggil updateTenantSettings di luar panel Superadmin tidak mengirim kolom entitlement', () => {
    const offenders = walk(resolve(root, 'src'))
      .filter((file) => !file.includes(`${join('pages', 'superadmin')}`))
      .filter((file) => {
        const src = readFileSync(file, 'utf8');
        const calls = src.match(/updateTenantSettings\(\{[\s\S]*?\}\)/g) || [];
        return calls.some((call) => PROTECTED.some((col) => new RegExp(`\\b${col}\\b`).test(call)));
      });
    expect(offenders).toEqual([]);
  });

  it('UPDATE tenants langsung di luar panel Superadmin hanya menulis kolom non-entitlement', () => {
    const offenders = walk(resolve(root, 'src'))
      .filter((file) => !file.includes(`${join('pages', 'superadmin')}`))
      .filter((file) => {
        const src = readFileSync(file, 'utf8');
        const updates = src.match(/\.from\('tenants'\)\s*\.update\(\{[\s\S]*?\}\)/g) || [];
        return updates.some((u) => PROTECTED.some((col) => new RegExp(`\\b${col}\\b`).test(u)));
      });
    expect(offenders).toEqual([]);
  });
});
