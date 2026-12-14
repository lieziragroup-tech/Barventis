import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const pgliteModule = process.env.BARVENTIS_PGLITE_MODULE || '@electric-sql/pglite';
const { PGlite } = require(pgliteModule);
const { pgcrypto } = require(join(dirname(require.resolve(pgliteModule)), 'contrib/pgcrypto.cjs'));
const migrations = new URL('../../../../supabase/migrations/', import.meta.url);
const v13 = '20261116000000_barventis_final_consolidated_v13.sql';
const patch = '20261211000000_daily_inventory_atomic_closing_v14.sql';
const tenant = '11111111-1111-4111-8111-111111111111';
const branchA = '22222222-2222-4222-8222-222222222201';
const branchB = '22222222-2222-4222-8222-222222222202';
const operator = '33333333-3333-4333-8333-333333333333';
const owner = '33333333-3333-4333-8333-333333333334';
const date = '2026-12-11';
const db = new PGlite({ extensions: { pgcrypto } });
const materials = [
  { material_id: 910001, out_qty: 1, out_confirmed: true, manual_in_qty: 2,
    manual_in_lots: [{ lot_key: 'fixture-lot', expiry_date: '2027-01-01', qty: 2 }] },
  { material_id: 910002, out_qty: 2, out_confirmed: true },
];
const scenarios = {};
const sql = async (name) => db.exec(await readFile(new URL(name, migrations), 'utf8'));
const snapshot = async () => (await db.query(`
  SELECT
    (SELECT jsonb_agg(to_jsonb(x) ORDER BY x.id) FROM daily_inventories x WHERE tenant_id = $1) AS headers,
    (SELECT jsonb_agg(to_jsonb(x) ORDER BY x.id) FROM daily_inventory_items x WHERE tenant_id = $1) AS details,
    (SELECT jsonb_agg(to_jsonb(x) ORDER BY x.id) FROM materials x WHERE tenant_id = $1) AS materials,
    (SELECT jsonb_agg(to_jsonb(x) ORDER BY x.id) FROM material_batches x WHERE tenant_id = $1) AS lots,
    (SELECT jsonb_agg(to_jsonb(x) ORDER BY x.id) FROM transactions x WHERE tenant_id = $1) AS ledger
`, [tenant])).rows[0];
const save = async (branch, items, closing) => (await db.query(
  'SELECT public.save_daily_inventory_atomic_v14($1, $2, $3, $4, $5, $6) AS result',
  [tenant, branch, date, 'RESTO', JSON.stringify(items), closing],
)).rows[0].result;
const as = async (user) => db.exec(`RESET ROLE; SET request.jwt.claim.sub = '${user}'; SET ROLE authenticated;`);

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
  `);
  await sql(v13);
  await db.exec(`
    ALTER TABLE public.daily_inventory_items DROP COLUMN terpakai_qty;
    ALTER TABLE public.daily_inventory_items ADD COLUMN terpakai_qty numeric
      GENERATED ALWAYS AS (coalesce(out_qty, 0) + coalesce(waste_qty, 0)) STORED;
    INSERT INTO tenants (id, name) VALUES ('${tenant}', 'TC-INV-029');
    INSERT INTO branches (id, tenant_id, code, name) VALUES
      ('${branchA}', '${tenant}', 'QA-A', 'Cabang A'),
      ('${branchB}', '${tenant}', 'QA-B', 'Cabang B');
    INSERT INTO users (id, tenant_id, branch_id, role) VALUES
      ('${operator}', '${tenant}', '${branchA}', 'Bar'),
      ('${owner}', '${tenant}', '${branchA}', 'Owner');
    INSERT INTO materials (id, tenant_id, branch_id, name, unit, category, is_active, qty_resto, qty_central, expiry_tracking_enabled) VALUES
      (910001, '${tenant}', '${branchA}', 'Material A1', 'pcs', 'BAHAN', true, 10, 1, true),
      (910002, '${tenant}', '${branchA}', 'Material A2', 'pcs', 'BAHAN', true, 20, 2, false),
      (920001, '${tenant}', '${branchB}', 'Material B1', 'pcs', 'BAHAN', true, 30, 3, false);
  `);
  await as(operator);
  await assert.rejects(db.query(
    'SELECT public.save_daily_inventory_manual_in_v6($1, $2, $3, $4, false, $5)',
    [tenant, date, 'RESTO', JSON.stringify(materials), operator],
  ), { code: '428C9' });
  scenarios.generatedColumnBeforeMigration = { sqlstate: '428C9' };
  await db.exec('RESET ROLE');
  await sql(patch);
  const { rows: [column] } = await db.query(`
    SELECT is_generated, column_default FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'daily_inventory_items' AND column_name = 'terpakai_qty'
  `);
  assert.deepEqual(column, { is_generated: 'NEVER', column_default: '0' });
  scenarios.generatedColumnAfterMigration = column;

  await as(owner);
  const otherDraft = await save(branchB, [{ material_id: 920001, out_qty: 4, manual_in_qty: 1, out_confirmed: true }], false);
  assert.equal(otherDraft.status, 'draft');
  await as(operator);
  const draft = await save(branchA, materials, false);
  assert.equal(draft.status, 'draft');
  await db.exec('RESET ROLE');
  const before = await snapshot();
  assert.equal(before.headers.length, 2);
  assert.deepEqual(before.materials.map(row => row.qty_resto), [10, 20, 30]);

  await as(operator);
  await assert.rejects(save(branchB, [{ material_id: 920001 }], false), { code: '42501' });
  await assert.rejects(save(branchA, [...materials, { material_id: 920001 }], true), {
    message: 'Setiap material inventaris harus unik dan berasal dari cabang aktif.',
  });
  await db.exec('RESET ROLE');
  assert.deepEqual(await snapshot(), before);
  scenarios.branchAccess = 'PASS';

  const edited = materials.map(item => ({ ...item, out_qty: 3 }));
  await db.exec(`
    CREATE FUNCTION tc_inv_029_fail() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_TABLE_NAME = 'materials' THEN
        IF (SELECT qty_resto FROM materials WHERE id = 910001) = 9
          AND EXISTS (SELECT 1 FROM daily_inventory_items WHERE material_id = 910002 AND out_qty = 3)
          AND EXISTS (SELECT 1 FROM transactions WHERE material_id = 910002 AND source_module = 'daily_inventory')
          AND EXISTS (SELECT 1 FROM material_batches WHERE material_id = 910001) THEN
          RAISE EXCEPTION 'TC-INV-029: second stock update failed after prior writes';
        END IF;
      ELSE
        IF (SELECT qty_resto FROM materials WHERE id = 910001) = 9
          AND (SELECT qty_resto FROM materials WHERE id = 910002) = 17
          AND EXISTS (SELECT 1 FROM daily_inventory_items WHERE material_id = 910002 AND out_qty = 3)
          AND EXISTS (SELECT 1 FROM transactions WHERE material_id = 910002 AND source_module = 'daily_inventory')
          AND EXISTS (SELECT 1 FROM material_batches WHERE material_id = 910001) THEN
          RAISE EXCEPTION 'TC-INV-029: status update failed after prior writes';
        END IF;
      END IF;
      RAISE EXCEPTION 'TC-INV-029: fixture failed to observe expected writes';
    END;
    $$;
  `);
  const failures = [
    {
      name: 'secondStockUpdate',
      table: 'materials',
      when: 'OLD.id = 910002',
      items: edited,
      message: 'TC-INV-029: second stock update failed after prior writes',
    },
    {
      name: 'headerUpdate',
      table: 'daily_inventories',
      when: "NEW.status IN ('verified', 'closed')",
      items: edited,
      message: 'TC-INV-029: status update failed after prior writes',
    },
  ];
  for (const { name, table, when, items, message } of failures) {
    await db.exec(`
      CREATE TRIGGER tc_inv_029_failure BEFORE UPDATE ON ${table}
      FOR EACH ROW WHEN (${when}) EXECUTE FUNCTION tc_inv_029_fail()
    `);
    await as(operator);
    await assert.rejects(save(branchA, items, true), { code: 'P0001', message });
    await db.exec(`RESET ROLE; DROP TRIGGER tc_inv_029_failure ON ${table}`);
    const after = await snapshot();
    assert.deepEqual(after, before);
    scenarios[name] = { sqlstate: 'P0001', message, snapshotIdentical: true, after };
  }

  await as(operator);
  const retry = await save(branchA, edited, true);
  assert.equal(retry.status, 'verified');
  assert.equal(retry.inventory_id, draft.inventory_id);
  await db.exec('RESET ROLE');
  const committed = await snapshot();
  assert.deepEqual(committed.materials.map(row => row.qty_resto), [9, 17, 30]);
  assert.equal(committed.headers.find(row => row.id === otherDraft.inventory_id).status, 'draft');
  assert.equal(committed.ledger.filter(row => row.source_module === 'daily_inventory_manual_in').length, 1);
  assert.equal(committed.lots.length, 1);

  await as(operator);
  await assert.rejects(save(branchA, edited, true), /sudah terkunci/);
  await db.exec('RESET ROLE');
  assert.deepEqual(await snapshot(), committed);
  scenarios.retry = { result: retry, duplicateRejected: true, stocks: committed.materials.map(row => row.qty_resto) };

  await as(owner);
  const otherClosed = await save(branchB, [{ material_id: 920001, out_qty: 4, manual_in_qty: 1, out_confirmed: true }], true);
  assert.equal(otherClosed.inventory_id, otherDraft.inventory_id);
  await db.exec('RESET ROLE');
  const bothClosed = await snapshot();
  assert.deepEqual(bothClosed.materials.map(row => row.qty_resto), [9, 17, 27]);
  assert.equal(bothClosed.ledger.find(row => row.material_id === 920001 && row.source_module === 'daily_inventory_manual_in').branch_id, branchB);
  scenarios.otherBranch = { result: otherClosed, stocks: bothClosed.materials.map(row => row.qty_resto) };
  console.log(JSON.stringify({ status: 'PASS', testCase: 'TC-INV-029', before, scenarios }, null, 2));
} catch (error) {
  console.error(error.stack?.split("\n").slice(0, 6).join("\n"), error.code, error.where);
  process.exitCode = 1;
} finally {
  await db.close();
}
