import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// PL-12 opsi D (dipilih Owner 28 Des 2026): jejak perubahan saklar penegakan global di plan_setting_changes.
// Perilaku SQL diuji di supabase/tests/plans-rpc/run.sh (skenario 04 dan jalur rollback, PostgreSQL lokal);
// tes ini menjaga isi migrasi dan rollback supaya tidak bergeser diam-diam.
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');

const stamp = '20261227000110';
const migration = read(`supabase/migrations/${stamp}_plan_setting_changes.sql`);
const rollback = read(`supabase/rollback/${stamp}_rollback_plan_setting_changes.sql`);
const tp2 = read('supabase/migrations/20261227000100_plans_superadmin_rpcs.sql');
const apiSource = read('src/services/api.js');

const fnBody = (sql, name) => {
  const start = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  expect(start, `fungsi ${name}`).toBeGreaterThan(-1);
  const open = sql.indexOf('AS $function$', start);
  return sql.slice(open + 13, sql.indexOf('$function$;', open + 13));
};
const INSERT_LINE = / {2}INSERT INTO public\.plan_setting_changes \(key, old_value, new_value, changed_by\) VALUES \(p_key, v_old, p_value, auth\.uid\(\)\);\n/;

describe('PL-12 opsi D: tabel plan_setting_changes', () => {
  const tableSql = migration.slice(migration.indexOf('CREATE TABLE IF NOT EXISTS public.plan_setting_changes'), migration.indexOf(');', migration.indexOf('CREATE TABLE IF NOT EXISTS public.plan_setting_changes')));

  it('kolom jejak lengkap, pelaku wajib, dan tanpa kolom tenant_id (saklar bersifat global, jalur hapus tenant tidak menyentuhnya)', () => {
    for (const col of ['id uuid PRIMARY KEY', 'key text NOT NULL', 'old_value jsonb,', 'new_value jsonb NOT NULL', 'changed_by uuid NOT NULL', 'changed_at timestamptz NOT NULL DEFAULT clock_timestamp()']) {
      expect(tableSql, col).toContain(col);
    }
    expect(tableSql).not.toContain('tenant_id');
  });

  it('pelindung append-only: UPDATE dan DELETE per baris serta TRUNCATE per pernyataan, semuanya 42501', () => {
    expect(migration).toMatch(/CREATE TRIGGER bv2_plan_setting_changes_guard_trg\s+BEFORE UPDATE OR DELETE ON public\.plan_setting_changes\s+FOR EACH ROW EXECUTE FUNCTION public\.bv2_plan_setting_changes_guard\(\)/);
    expect(migration).toMatch(/CREATE TRIGGER bv2_plan_setting_changes_truncate_trg\s+BEFORE TRUNCATE ON public\.plan_setting_changes\s+FOR EACH STATEMENT EXECUTE FUNCTION public\.bv2_plan_setting_changes_guard\(\)/);
    const guard = fnBody(migration, 'bv2_plan_setting_changes_guard');
    expect(guard).toContain("ERRCODE = '42501'");
    expect(guard).not.toMatch(/RETURN (NEW|OLD)/);
  });

  it('RLS aktif, klien hanya SELECT, kebijakan baca hanya Super Admin, fungsi pelindung tidak dapat dieksekusi klien', () => {
    expect(migration).toContain('ALTER TABLE public.plan_setting_changes ENABLE ROW LEVEL SECURITY;');
    expect(migration).toContain('REVOKE ALL ON public.plan_setting_changes FROM PUBLIC, anon, authenticated;');
    expect(migration).toContain('GRANT SELECT ON public.plan_setting_changes TO authenticated;');
    expect(migration).not.toMatch(/GRANT (INSERT|UPDATE|DELETE|TRUNCATE|ALL)/);
    expect(migration).toMatch(/CREATE POLICY plan_setting_changes_select_superadmin ON public\.plan_setting_changes\s+FOR SELECT TO authenticated USING \(public\.is_super_admin\(\)\);/);
    expect(migration).toContain('REVOKE ALL ON FUNCTION public.bv2_plan_setting_changes_guard() FROM PUBLIC, anon, authenticated;');
  });
});

describe('PL-12 opsi D: set_plan_setting_v1 versi baru', () => {
  const body = fnBody(migration, 'set_plan_setting_v1');

  it('SECURITY DEFINER, search_path terkunci, dan pemeriksaan Super Admin tetap pernyataan pertama', () => {
    const head = migration.slice(migration.indexOf('CREATE OR REPLACE FUNCTION public.set_plan_setting_v1('), migration.indexOf('AS $function$', migration.indexOf('CREATE OR REPLACE FUNCTION public.set_plan_setting_v1(')));
    expect(head).toContain('SECURITY DEFINER');
    expect(head).toContain("SET search_path TO 'public', 'pg_temp'");
    expect(body.trimStart().startsWith('DECLARE')).toBe(true);
    expect(body.indexOf('IF NOT public.is_super_admin() THEN')).toBeLessThan(body.indexOf('INSERT INTO'));
    expect(body).toContain("ERRCODE = '42501'");
  });

  it('menulis tepat satu baris jejak dalam fungsi yang sama dan tetap tidak menyentuh audit_logs', () => {
    expect(body.match(/INSERT INTO public\.plan_setting_changes/g)).toHaveLength(1);
    expect(body).toMatch(INSERT_LINE);
    expect(body).not.toContain('audit');
  });

  it('identik dengan versi TP-2 selain satu baris jejak itu (validasi, hasil, dan penguncian tidak bergeser)', () => {
    expect(body.replace(INSERT_LINE, '')).toBe(fnBody(tp2, 'set_plan_setting_v1'));
  });

  it('hak akses dinyatakan ulang: dicabut dari PUBLIC, anon, authenticated, diberikan hanya ke authenticated', () => {
    expect(migration).toContain('REVOKE ALL ON FUNCTION public.set_plan_setting_v1(text, jsonb) FROM PUBLIC, anon, authenticated;');
    expect(migration).toContain('GRANT EXECUTE ON FUNCTION public.set_plan_setting_v1(text, jsonb) TO authenticated;');
    expect(migration).not.toMatch(/TO authenticated, anon|TO anon|TO PUBLIC/);
  });
});

describe('PL-12 opsi D: rollback', () => {
  it('mengembalikan set_plan_setting_v1 persis ke versi TP-2', () => {
    expect(fnBody(rollback, 'set_plan_setting_v1')).toBe(fnBody(tp2, 'set_plan_setting_v1'));
    expect(rollback).not.toContain('INSERT INTO public.plan_setting_changes');
  });

  it('tidak pernah menghapus riwayat: tabel hanya di-DROP pada cabang kosong, setelah hitungan baris', () => {
    expect(rollback.match(/DROP TABLE/g)).toHaveLength(1);
    expect(rollback).not.toMatch(/DELETE FROM|TRUNCATE/);
    const countAt = rollback.indexOf("SELECT count(*) FROM public.plan_setting_changes");
    const ifAt = rollback.indexOf('IF n > 0 THEN');
    const elseAt = rollback.indexOf('ELSE', ifAt);
    const dropAt = rollback.indexOf('DROP TABLE');
    expect(countAt).toBeGreaterThan(-1);
    expect(countAt).toBeLessThan(ifAt);
    expect(dropAt).toBeGreaterThan(elseAt);
    expect(rollback).toContain('dipertahankan');
  });

  it('aman dijalankan ulang bila tabel sudah tidak ada', () => {
    expect(rollback).toContain("to_regclass('public.plan_setting_changes') IS NULL");
  });
});

describe('PL-12 opsi D: kecocokan dengan klien dan siklus rilis', () => {
  it('api.getPlanSettingChanges membaca tabel dan kolom yang benar-benar ada di migrasi', () => {
    const start = apiSource.indexOf('async getPlanSettingChanges(');
    expect(start).toBeGreaterThan(-1);
    const fn = apiSource.slice(start, apiSource.indexOf('\n  },', start));
    expect(fn).toContain(".from('plan_setting_changes')");
    const selected = fn.match(/\.select\('([^']+)'\)/)[1].split(',');
    const tableSql = migration.slice(migration.indexOf('CREATE TABLE IF NOT EXISTS public.plan_setting_changes'));
    for (const col of selected) expect(tableSql, col).toMatch(new RegExp(`\\n  ${col} `));
  });

  it('migrasi, rollback, dan skenario SQL tidak memuat em-dash (gaya penulisan studio)', () => {
    for (const text of [migration, rollback, read('supabase/tests/plans-rpc/04_setting_trail.sql')]) expect(text).not.toContain('\u2014');
  });

  it('manifes rilis memuat migrasi ini tepat sekali dan terurut (diterapkan ke hosted 29 Des 2026, versi hosted 20261229160741)', () => {
    const manifest = JSON.parse(read('public/barventis-release.json'));
    const listed = manifest.required_application_migrations;
    expect(listed.filter((v) => v === stamp)).toHaveLength(1);
    expect([...listed].sort()).toEqual(listed);
  });
});
