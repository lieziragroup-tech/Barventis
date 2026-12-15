import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const pgliteModule = process.env.BARVENTIS_PGLITE_MODULE || '@electric-sql/pglite';
const { PGlite } = require(pgliteModule);
const { pgcrypto } = require(join(dirname(require.resolve(pgliteModule)), 'contrib/pgcrypto.cjs'));
const migrations = new URL('../../../../supabase/migrations/', import.meta.url);
const db = new PGlite({ extensions: { pgcrypto } });
const tenant = '11111111-1111-4111-8111-111111111111';
const branchA = '22222222-2222-4222-8222-222222222221';
const branchB = '22222222-2222-4222-8222-222222222222';
const headBar = '33333333-3333-4333-8333-333333333331';
const owner = '33333333-3333-4333-8333-333333333332';
const read = (branch, start, end) => db.query(
  'SELECT * FROM public.get_expected_usage_for_range_v18($1,$2,$3,$4) ORDER BY material_id,coverage',
  [tenant, branch, start, end],
);
const as = (user) => db.exec(`RESET ROLE; SET request.jwt.claim.sub = '${user}'; SET ROLE authenticated;`);

try {
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;
    CREATE SCHEMA auth;
    CREATE SCHEMA storage;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql AS $$ SELECT current_user::text $$;
    CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean);
    CREATE TABLE storage.objects (id uuid, bucket_id text, name text, owner uuid);
    GRANT USAGE ON SCHEMA auth TO authenticated;
  `);
  for (const file of ['20261116000000_barventis_final_consolidated_v13.sql', '20261214010100_expected_usage_by_sales_date.sql']) {
    await db.exec(await readFile(new URL(file, migrations), 'utf8'));
  }
  // Supabase gives authenticated users table grants in addition to table RLS.
  await db.exec(`
    INSERT INTO public.tenants (id, name) VALUES ('${tenant}', 'October GAP QA');
    INSERT INTO public.branches (id, tenant_id, code, name) VALUES
      ('${branchA}', '${tenant}', 'QA-A', 'Cabang A'),
      ('${branchB}', '${tenant}', 'QA-B', 'Cabang B');
    INSERT INTO public.users (id, tenant_id, branch_id, role) VALUES
      ('${headBar}', '${tenant}', '${branchA}', 'Bar'),
      ('${owner}', '${tenant}', '${branchA}', 'Owner');
    INSERT INTO public.materials (id, tenant_id, branch_id, name, unit, category) VALUES
      (910001, '${tenant}', '${branchA}', 'Mineral', 'pcs', 'BAHAN'),
      (910002, '${tenant}', '${branchA}', 'Teori lama', 'pcs', 'BAHAN'),
      (920001, '${tenant}', '${branchB}', 'Mineral', 'pcs', 'BAHAN');
  `);
  await db.exec(`
    GRANT SELECT ON public.expected_usage TO authenticated;
    INSERT INTO public.expected_usage (tenant_id, branch_id, week_start, week_end, material_id, expected_qty, expected_cost_value, source_file_hash, total_sold) VALUES
      ('${tenant}', '${branchA}', '2026-10-01', '2026-10-31', 910001, 1, 2300, 'dated-a', 1),
      ('${tenant}', '${branchA}', '2026-10-01', '2026-10-31', 910002, 3, 6900, 'legacy-a', 3),
      ('${tenant}', '${branchB}', '2026-10-01', '2026-10-31', 920001, 11, 25300, 'dated-a', 11);
    INSERT INTO public.expected_usage_daily (tenant_id, branch_id, sales_date, material_id, stock_unit,
      expected_qty, expected_cost_value, total_sold, source_file_hash) VALUES
      ('${tenant}', '${branchA}', '2026-10-01', 910001, 'pcs', 1, 2300, 1, 'dated-a'),
      ('${tenant}', '${branchB}', '2026-10-01', 920001, 'pcs', 11, 25300, 11, 'dated-a');
  `);
  await as(headBar);
  const dayOne = (await read(branchA, '2026-10-01', '2026-10-01')).rows;
  assert.deepEqual(dayOne.map(row => [Number(row.material_id), row.expected_qty, row.coverage]),
    [[910001, '1', 'exact'], [910002, null, 'legacy_unallocated']]);
  const dayTwo = (await read(branchA, '2026-10-02', '2026-10-02')).rows;
  assert.deepEqual(dayTwo.map(row => [Number(row.material_id), row.expected_qty]), [[910002, null]]);
  const month = (await read(branchA, '2026-10-01', '2026-10-31')).rows;
  assert.deepEqual(month.map(row => [Number(row.material_id), Number(row.expected_qty), row.coverage]),
    [[910001, 1, 'exact'], [910002, 3, 'legacy_period']]);
  assert.equal((await read(branchB, '2026-10-01', '2026-10-31')).rows.length, 0);
  assert.equal((await read(null, '2026-10-01', '2026-10-31')).rows.length, 2);
  await assert.rejects(db.query("SELECT public.get_daily_pos_theoretical_usage_v9($1, '2026-10-01')", [tenant]), { code: '42501' });

  await as(owner);
  assert.equal((await read(branchB, '2026-10-01', '2026-10-31')).rows[0].expected_qty, '11');
  assert.equal((await read(null, '2026-10-01', '2026-10-31')).rows.length, 3);
  console.log('PASS expected ESB usage by day and month, no legacy double-count, legacy gaps explicit, branch-scoped read, old RPC inaccessible.');
} finally {
  await db.close();
}
