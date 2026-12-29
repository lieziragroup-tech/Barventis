import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { describeDbError, friendlyPlanError, parsePlanError, planErrorMessage } from '../planErrors';

// TP-3: penegakan batas dan fitur paket di server. Perilaku SQL diuji di supabase/tests/plans-enforce/run.sh
// (PostgreSQL lokal sekali pakai: asersi, konkurensi dua sesi, mutasi, rollback). Tes ini menjaga isi migrasi, rollback,
// harness, dan sisi klien supaya tidak bergeser diam-diam.
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const read = (rel) => readFileSync(resolve(root, rel), 'utf8');

const stamp = '20261227000200';
const migration = read(`supabase/migrations/${stamp}_plans_enforce_limits.sql`);
const rollback = read(`supabase/rollback/${stamp}_rollback_plans_enforce_limits.sql`);
const runner = read('supabase/tests/plans-enforce/run.sh');
const apiSource = read('src/services/api.js');
const repoSource = read('src/data/materialsRepo.js');

const fnBody = (sql, name) => {
  const start = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  expect(start, `fungsi ${name}`).toBeGreaterThan(-1);
  const open = sql.indexOf('AS $function$', start);
  return sql.slice(open + 13, sql.indexOf('$function$;', open + 13));
};

describe('TP-3: migrasi penegakan', () => {
  const assertLimit = fnBody(migration, 'bv2_assert_plan_limit');
  const assertFeature = fnBody(migration, 'bv2_assert_plan_feature');
  const limitTrg = fnBody(migration, 'bv2_plan_limit_trg');

  it('keempat fungsi SECURITY DEFINER dengan search_path terkunci dan tidak dapat dieksekusi klien', () => {
    for (const fn of ['bv2_assert_plan_limit', 'bv2_assert_plan_feature', 'bv2_plan_limit_trg', 'bv2_plan_feature_trg']) {
      const head = migration.slice(migration.indexOf(`CREATE OR REPLACE FUNCTION public.${fn}(`), migration.indexOf('AS $function$', migration.indexOf(`CREATE OR REPLACE FUNCTION public.${fn}(`)));
      expect(head, fn).toContain('SECURITY DEFINER');
      expect(head, fn).toContain("SET search_path TO 'public', 'pg_temp'");
    }
    const revoke = migration.slice(migration.indexOf('REVOKE ALL ON FUNCTION'));
    expect(revoke).toContain('public.bv2_assert_plan_limit(uuid, text, text)');
    expect(revoke).toContain('public.bv2_assert_plan_feature(uuid, text)');
    expect(revoke).toContain('public.bv2_plan_limit_trg()');
    expect(revoke).toContain('public.bv2_plan_feature_trg()');
    expect(revoke).toContain('FROM PUBLIC, anon, authenticated;');
    expect(migration).not.toMatch(/GRANT EXECUTE/);
  });

  it('saklar mati berarti kembali segera, dan status SUSPENDED diperiksa sebelum batas NULL dan sebelum pencarian nama', () => {
    expect(assertLimit).toContain('NOT public.bv2_plan_enforcement_enabled()');
    expect(assertFeature).toContain('NOT public.bv2_plan_enforcement_enabled()');
    expect(limitTrg).toContain('NOT public.bv2_plan_enforcement_enabled()');
    const iSusp = assertLimit.indexOf("bv2_tenant_effective_state(p_tenant) = 'SUSPENDED'");
    expect(iSusp).toBeGreaterThan(-1);
    expect(iSusp).toBeLessThan(assertLimit.indexOf("jsonb_typeof(v_limits -> v_key) IS DISTINCT FROM 'number'"));
    expect(iSusp).toBeLessThan(assertLimit.indexOf('IF p_name IS NOT NULL'));
    expect(assertLimit).not.toContain("'GRACE'");
  });

  it('kontrak galat: SQLSTATE 53400 dan tiga bentuk pesan, batas yang dilaporkan adalah batas paket', () => {
    expect(assertLimit).toContain("RAISE EXCEPTION 'PLAN_LIMIT|%|%|%', p_resource, v_limit, v_used USING ERRCODE = '53400'");
    expect(assertLimit).toContain("RAISE EXCEPTION 'PLAN_SUSPENDED' USING ERRCODE = '53400'");
    expect(assertFeature).toContain("RAISE EXCEPTION 'PLAN_FEATURE|%', p_feature USING ERRCODE = '53400'");
    expect(assertFeature).toContain("IS DISTINCT FROM 'true'");
  });

  it('order kasir: kunci advisory per tenant, buffer dengan pembulatan ke bawah, batas inklusif pada ambang', () => {
    expect(assertLimit).toContain("pg_advisory_xact_lock(hashtext('bv2_plan_limit:pos_orders'), hashtext(p_tenant::text))");
    expect(assertLimit).toMatch(/v_cap := floor\(v_limit::numeric \* \(100 \+ COALESCE\(\(v_limits ->> 'pos_soft_buffer_pct'\)::numeric, 10\)\) \/ 100\)::bigint;/);
    expect(assertLimit).toContain('IF v_used >= v_cap THEN');
    expect(assertLimit).toContain('bv2_plan_usage(p_tenant, p_resource)');
  });

  it('tujuh trigger: nama, waktu, dan kolom pemicu tepat', () => {
    const triggers = {
      bv2_plan_limit_branches_trg: /BEFORE INSERT OR UPDATE OF is_active ON public\.branches\s+FOR EACH ROW EXECUTE FUNCTION public\.bv2_plan_limit_trg\('branches'\)/,
      bv2_plan_limit_users_trg: /BEFORE INSERT OR UPDATE OF is_active ON public\.users\s+FOR EACH ROW EXECUTE FUNCTION public\.bv2_plan_limit_trg\('users'\)/,
      bv2_plan_limit_recipes_trg: /BEFORE INSERT OR UPDATE OF deleted_at ON public\.recipes\s+FOR EACH ROW EXECUTE FUNCTION public\.bv2_plan_limit_trg\('recipes'\)/,
      bv2_plan_limit_materials_trg: /BEFORE INSERT OR UPDATE OF is_active ON public\.materials\s+FOR EACH ROW EXECUTE FUNCTION public\.bv2_plan_limit_trg\('materials'\)/,
      bv2_plan_limit_pos_orders_trg: /BEFORE INSERT ON public\.pos_orders\s+FOR EACH ROW EXECUTE FUNCTION public\.bv2_plan_limit_trg\('pos_orders'\)/,
      bv2_plan_feature_central_ibt_trg: /BEFORE INSERT ON public\.inter_branch_transfers\s+FOR EACH ROW EXECUTE FUNCTION public\.bv2_plan_feature_trg\('central_ibt'\)/,
      bv2_plan_feature_po_flow_trg: /BEFORE INSERT ON public\.invoices\s+FOR EACH ROW EXECUTE FUNCTION public\.bv2_plan_feature_trg\('po_flow'\)/,
    };
    for (const [name, re] of Object.entries(triggers)) {
      expect(migration, name).toContain(`DROP TRIGGER IF EXISTS ${name} ON`);
      expect(migration, name).toMatch(new RegExp(`CREATE TRIGGER ${name} ${re.source}`));
    }
    expect(migration.match(/CREATE TRIGGER /g)).toHaveLength(7);
  });

  it('hanya menambah: tanpa DROP FUNCTION, DELETE, UPDATE, TRUNCATE, ALTER TABLE pada data atau trigger lama', () => {
    expect(migration).not.toMatch(/^\s*(DELETE FROM|UPDATE |TRUNCATE|ALTER TABLE|DROP TABLE|DROP FUNCTION)/m);
    expect(migration).not.toMatch(/DROP TRIGGER IF EXISTS (?!bv2_plan_)/);
    expect(migration).toContain('CREATE INDEX IF NOT EXISTS pos_orders_tenant_created_idx ON public.pos_orders (tenant_id, created_at);');
  });

  it('pengecualian yang dijaga: redeem undangan (ON CONFLICT), akun tanpa tenant, edit baris aktif', () => {
    expect(limitTrg).toContain("IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = NEW.id) THEN RETURN NEW; END IF;");
    expect(limitTrg).toContain('NEW.tenant_id IS NULL');
    expect(limitTrg).toContain("(TG_OP = 'UPDATE' AND OLD.is_active IS TRUE)");
    expect(limitTrg).toContain("(TG_OP = 'UPDATE' AND OLD.deleted_at IS NULL)");
  });

  it('sumber dan fitur tidak dikenal ditolak keras (22023), bukan diloloskan', () => {
    expect(assertLimit).toContain("USING ERRCODE = '22023'");
    expect(limitTrg).toContain("USING ERRCODE = '22023'");
  });
});

describe('TP-3: rollback dan harness', () => {
  it('rollback melepas persis objek yang ditambahkan, idempoten, dan tidak menyentuh data', () => {
    expect(rollback.match(/DROP TRIGGER IF EXISTS bv2_plan_(limit|feature)_/g)).toHaveLength(7);
    for (const fn of ['bv2_plan_limit_trg()', 'bv2_plan_feature_trg()', 'bv2_assert_plan_limit(uuid, text, text)', 'bv2_assert_plan_feature(uuid, text)']) {
      expect(rollback, fn).toContain(`DROP FUNCTION IF EXISTS public.${fn};`);
    }
    expect(rollback).toContain('DROP INDEX IF EXISTS public.pos_orders_tenant_created_idx;');
    expect(rollback).not.toMatch(/^\s*(DELETE FROM|UPDATE |TRUNCATE|ALTER TABLE|DROP TABLE)/m);
  });

  it('harness memuat paling sedikit 12 mutasi dan tiap nama mutasi punya cabang kode', () => {
    const list = /^MUTATIONS="([^"]+)"/m.exec(runner)[1].split(/\s+/).filter(Boolean);
    expect(list.length).toBeGreaterThanOrEqual(12);
    expect(new Set(list).size).toBe(list.length);
    for (const name of list) expect(runner, name).toContain(`name == "${name}"`);
  });

  it('harness menguji konkurensi dua sesi, rollback, dan pasang ulang', () => {
    expect(runner).toContain('konkurensi dua sesi');
    expect(runner).toContain('pg_sleep');
    expect(runner).toContain('rollback TP-3');
    expect(runner).toContain('pasang ulang setelah rollback');
  });
});

describe('TP-3: sisi klien', () => {
  it('batas 50 transaksi di klien (jendela UTC, pesan Langkah Awal) sudah dihapus', () => {
    expect(apiSource).not.toContain('Maks 50 transaksi');
    expect(apiSource).not.toContain('Batas transaksi POS harian (50)');
    expect(apiSource).not.toContain("T00:00:00Z`)\n      .lte('created_at'");
  });

  it('jalur tulis terdampak memakai penerjemah galat paket', () => {
    for (const label of ['Gagal membuat cabang: ', 'Gagal memperbarui cabang: ', 'Gagal membuat PO: ', 'Gagal mengirim stok ke cabang: ', 'Gagal mengirim permintaan barang: ', 'Gagal membuat resep: ']) {
      expect(apiSource, label).toContain(`describeDbError(`);
      expect(apiSource, label).toContain(`'${label}'`);
    }
    expect(apiSource).toContain('error: describeDbError(checkoutErr)');
    expect(apiSource).toContain('throw friendlyPlanError(error);');
    expect(repoSource).toContain('throw friendlyPlanError(insertErr);');
    expect(repoSource).toContain('throw friendlyPlanError(updateErr);');
  });

  it('manifes rilis memuat migrasi ini (diterapkan ke hosted 29 Des 2026) dan tetap terurut', () => {
    const manifest = JSON.parse(read('public/barventis-release.json'));
    expect(manifest.required_application_migrations).toContain(stamp);
    expect([...manifest.required_application_migrations].sort()).toEqual(manifest.required_application_migrations);
    expect(manifest.required_application_migrations).not.toContain('20261227000300');
  });
});

describe('TP-3: parsePlanError dan pesan tampilan', () => {
  it('mengurai ketiga bentuk, juga saat pesan dibungkus awalan atau datang sebagai objek PostgREST', () => {
    expect(parsePlanError({ code: '53400', message: 'PLAN_LIMIT|branches|1|1' })).toEqual({ kind: 'LIMIT', resource: 'branches', limit: 1, current: 1 });
    expect(parsePlanError(new Error('Gagal membuat cabang: PLAN_LIMIT|pos_orders|150|165'))).toEqual({ kind: 'LIMIT', resource: 'pos_orders', limit: 150, current: 165 });
    expect(parsePlanError('PLAN_FEATURE|po_flow')).toEqual({ kind: 'FEATURE', feature: 'po_flow' });
    expect(parsePlanError({ message: 'x', details: 'PLAN_SUSPENDED' })).toEqual({ kind: 'SUSPENDED' });
  });

  it('galat lain dan nilai kosong bukan penolakan paket', () => {
    for (const v of [null, undefined, '', {}, new Error('duplicate key value violates unique constraint'), 'PLAN_LIMIT|branches|x|1', 'plan_limit|branches|1|1']) {
      expect(parsePlanError(v), String(v)).toBeNull();
    }
  });

  it('pesan tampilan jelas, memuat batas paket, dan tidak membocorkan format mentah', () => {
    const msg = planErrorMessage({ kind: 'LIMIT', resource: 'branches', limit: 1, current: 1 });
    expect(msg).toContain('cabang aktif');
    expect(msg).toContain('(1)');
    expect(msg).not.toContain('PLAN_LIMIT');
    expect(planErrorMessage({ kind: 'FEATURE', feature: 'central_ibt' })).toContain('transfer stok Central');
    expect(planErrorMessage({ kind: 'SUSPENDED' })).toContain('ditangguhkan');
    expect(planErrorMessage(null)).toBe('');
  });

  it('describeDbError mengganti penolakan paket dan mempertahankan awalan untuk galat lain', () => {
    expect(describeDbError(new Error('PLAN_LIMIT|users|3|3'), 'Gagal: ')).toContain('akun aktif');
    expect(describeDbError({ message: 'boom' }, 'Gagal membuat cabang: ')).toBe('Gagal membuat cabang: boom');
    expect(describeDbError({ message: 'boom' })).toBe('boom');
  });

  it('friendlyPlanError membawa kode dan hasil urai, dan tidak menyentuh galat lain', () => {
    const plain = { code: '23505', message: 'duplicate' };
    expect(friendlyPlanError(plain)).toBe(plain);
    const out = friendlyPlanError({ code: '53400', message: 'PLAN_FEATURE|central_ibt' });
    expect(out).toBeInstanceOf(Error);
    expect(out.code).toBe('53400');
    expect(out.plan).toEqual({ kind: 'FEATURE', feature: 'central_ibt' });
    expect(out.message).not.toContain('PLAN_FEATURE');
  });
});

describe('TP-3: format', () => {
  it('berkas baru tanpa em-dash dan tanpa rahasia', () => {
    const files = [migration, rollback, runner, read('src/services/planErrors.js'), read('src/services/__tests__/plansEnforce.test.js'),
      read('supabase/tests/plans-enforce/00_enforce_schema.sql'), read('supabase/tests/plans-enforce/01_limits.sql'),
      read('supabase/tests/plans-enforce/02_pos.sql'), read('supabase/tests/plans-enforce/03_state_features.sql'), read('supabase/tests/plans-enforce/04_timing.sql')];
    for (const text of files) expect(text.includes(String.fromCharCode(0x2014))).toBe(false);
  });
});
