import { strict as assert } from 'node:assert';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const modulePath = process.env.BARVENTIS_PGLITE_MODULE || '@electric-sql/pglite';
const { PGlite } = require(modulePath);
const { pgcrypto } = require(join(dirname(require.resolve(modulePath)), 'contrib/pgcrypto.cjs'));
const db = new PGlite({ extensions: { pgcrypto } });
const migration = name => readFile(new URL(`../../../../supabase/migrations/${name}`, import.meta.url), 'utf8').then(sql => db.exec(sql));

const tenant = '00000000-0000-0000-0000-000000000001';
const branch = '00000000-0000-0000-0000-000000000002';
const otherBranch = '00000000-0000-0000-0000-000000000003';
const head = '00000000-0000-0000-0000-000000000004';
const bar = '00000000-0000-0000-0000-000000000005';
const otherHead = '00000000-0000-0000-0000-000000000006';
const login = uid => db.exec(`RESET ROLE; SET request.jwt.claim.sub = '${uid}'; SET ROLE authenticated`);
const args = (target, digest, mode = 'append', qty = 1, materialId = 910100) => [
  target, '2026-10-01', '2026-10-31', mode, 'esb-v2-' + digest.repeat(64),
  null, 'qa-esb.xlsx', 'ALL',
  JSON.stringify([{ salesDate: '2026-10-01', menu_name: 'Air Mineral', qty, total: 12000 }]),
  JSON.stringify([{ material_id: materialId, stock_unit: 'pcs', sales_date: '2026-10-01',
    expected_qty: qty, expected_cost_value: qty * 2300, total_sold: qty }]),
  JSON.stringify({ 'air mineral': { type: 'map', target: { kind: 'material', id: materialId } } })
];
const invoke = async params => (await db.query(
  'SELECT public.commit_esb_sales_import_v1($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) AS receipt', params
)).rows[0].receipt;
const readState = async () => {
  await db.exec('RESET ROLE');
  return (await db.query(`SELECT
    (SELECT count(*)::int FROM transactions WHERE branch_id=$1 AND type='POS_SALE') AS sales,
    (SELECT count(*)::int FROM expected_usage_daily WHERE branch_id=$1) AS daily,
    (SELECT count(*)::int FROM expected_usage WHERE branch_id=$1) AS legacy,
    (SELECT count(*)::int FROM pos_upload_logs WHERE branch_id=$1 AND superseded_at IS NULL) AS batches,
    (SELECT qty_resto::int FROM materials WHERE id=910100) AS stock,
    (SELECT expected_qty::int FROM expected_usage_daily WHERE branch_id=$1 LIMIT 1) AS expected`, [branch])).rows[0];
};

try {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth; CREATE SCHEMA storage;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql AS $$ SELECT current_user::text $$;
    CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    CREATE TABLE storage.objects (id uuid, bucket_id text, name text, owner uuid);
  `);
  await migration('20261116000000_barventis_final_consolidated_v13.sql');
  await db.exec(`
    ALTER TABLE public.users ADD COLUMN IF NOT EXISTS sub_role text;
    INSERT INTO tenants(id,name) VALUES ('${tenant}','QA ESB');
    INSERT INTO branches(id,tenant_id,name,is_active) VALUES
      ('${branch}','${tenant}','BSD',true),('${otherBranch}','${tenant}','Kasuna',true);
    INSERT INTO users(id,tenant_id,branch_id,role,sub_role,name) VALUES
      ('${head}','${tenant}','${branch}','Bar','HEAD_BAR','Head BSD'),
      ('${bar}','${tenant}','${branch}','Bar',NULL,'Bar BSD'),
      ('${otherHead}','${tenant}','${otherBranch}','Bar','HEAD_BAR','Head Kasuna');
    INSERT INTO materials(id,tenant_id,branch_id,name,unit,category,qty_resto) VALUES
      (910100,'${tenant}','${branch}','Air Mineral','pcs','Bahan',5),
      (910101,'${tenant}','${otherBranch}','Air Mineral','pcs','Bahan',7);
    GRANT USAGE ON SCHEMA public, auth TO authenticated;
  `);
  await migration('20261211000001_internal_roles_po_and_receipts.sql');
  await migration('20261214010100_expected_usage_by_sales_date.sql');
  await migration('20261214010200_commit_esb_sales_import.sql');

  await login(head);
  const first = await invoke(args(branch, 'a'));
  assert.equal(first.success, true);
  assert.equal(first.theoretical_materials, 1);
  const replay = await invoke(args(branch, 'a'));
  assert.equal(replay.duplicate, true);
  assert.equal(replay.reference_id, first.reference_id);
  const baseline = { sales: 1, daily: 1, legacy: 1, batches: 1, stock: 5, expected: 1 };
  assert.deepEqual(await readState(), baseline);

  await login(bar);
  await assert.rejects(invoke(args(branch, 'b')), { code: '42501' });
  await login(otherHead);
  await assert.rejects(invoke(args(branch, 'b')), { code: '42501' });
  const other = await invoke(args(otherBranch, 'c', 'append', 1, 910101));
  assert.equal(other.success, true);
  await login(head);
  await assert.rejects(invoke(args(branch, 'd')), { code: '23505' });
  assert.deepEqual(await readState(), baseline);

  await db.exec(`
    CREATE FUNCTION fail_audit_esb_fixture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      RAISE EXCEPTION 'qa: abort after batch write';
    END $$;
    CREATE TRIGGER fail_audit_esb_fixture BEFORE INSERT ON audit_logs FOR EACH ROW
      WHEN (NEW.action = 'IMPORT_ESB_SALES') EXECUTE FUNCTION fail_audit_esb_fixture();
  `);
  await login(head);
  await assert.rejects(invoke(args(branch, 'e', 'overwrite', 2)), /qa: abort after batch write/);
  assert.deepEqual(await readState(), baseline);
  await db.exec('DROP TRIGGER fail_audit_esb_fixture ON audit_logs');
  await login(head);
  assert.equal((await invoke(args(branch, 'e', 'overwrite', 2))).success, true);
  const overwriteReplay = await invoke(args(branch, 'e', 'overwrite', 2));
  assert.equal(overwriteReplay.duplicate, true);
  assert.deepEqual(await readState(), { ...baseline, expected: 2 });
  assert.equal((await db.query("SELECT count(*)::int n FROM pos_upload_logs WHERE superseded_at IS NOT NULL AND branch_id=$1", [branch])).rows[0].n, 1);
  const auditInfo = (await db.query(`SELECT count(*)::int n FROM audit_logs
    WHERE action='IMPORT_ESB_SALES' AND details->>'branch_id'=$1`, [branch])).rows[0];
  assert.equal(auditInfo.n, 2);
  const activeLog = (await db.query("SELECT id, mapping_decisions FROM pos_upload_logs WHERE superseded_at IS NULL AND branch_id=$1", [branch])).rows[0];
  assert.equal(String(activeLog.id), String(overwriteReplay.reference_id));
  assert.equal(activeLog.mapping_decisions['air mineral'].target.id, 910100);
  console.log('PASS ESB commit, retry, role/branch isolation, rollback, overwrite and physical stock invariant');
} finally {
  await db.close();
}
