import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');

const migration = read('supabase/migrations/20261222000000_fix_period_lock_delete_trigger_return.sql');
const rollback = read('supabase/rollback/20261222000000_rollback_fix_period_lock_delete_trigger_return.sql');
const manifest = JSON.parse(read('scripts/barventis-release.json'));

const functionBody = (sql, name) => {
  const start = sql.indexOf(`FUNCTION public.${name}()`);
  const end = sql.indexOf('$function$;', sql.indexOf('AS $function$', start));
  return sql.slice(start, end);
};

describe('F-14: trigger kunci periode tidak boleh membatalkan DELETE (20261222000000)', () => {
  for (const name of ['check_transaction_period_lock', 'check_opname_period_lock']) {
    it(`${name} mengembalikan OLD pada DELETE dan NEW pada INSERT/UPDATE`, () => {
      const body = functionBody(migration, name);
      expect(body).toMatch(/IF TG_OP = 'DELETE' THEN\s+RETURN OLD;\s+END IF;\s+RETURN NEW;\s+END;/);
    });

    it(`${name} tetap SECURITY DEFINER dengan search_path terkunci`, () => {
      const body = functionBody(migration, name);
      expect(body).toContain('SECURITY DEFINER');
      expect(body).toContain("SET search_path TO 'public', 'pg_temp'");
    });

    it(`${name} tetap menolak periode terkunci sebelum mengembalikan baris`, () => {
      const body = functionBody(migration, name);
      expect(body).toContain('public.is_period_locked(');
      expect(body.indexOf('RAISE EXCEPTION')).toBeLessThan(body.indexOf('RETURN OLD'));
    });

    it(`rollback ${name} memulihkan definisi lama tanpa RETURN OLD`, () => {
      const body = functionBody(rollback, name);
      expect(body).not.toContain('RETURN OLD');
      expect(body).toContain('RETURN NEW;');
    });
  }

  it('migrasi tidak menyentuh data dan hanya mengganti dua fungsi', () => {
    expect(migration).not.toMatch(/\b(DELETE FROM|UPDATE public\.|INSERT INTO|DROP )/);
    expect(migration.match(/CREATE OR REPLACE FUNCTION/g)).toHaveLength(2);
  });

  it('manifest rilis mewajibkan migrasi ini', () => {
    expect(manifest.required_application_migrations).toContain('20261222000000');
  });
});
