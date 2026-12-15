import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const pgliteModule = process.env.BARVENTIS_PGLITE_MODULE || '@electric-sql/pglite';
const { PGlite } = require(pgliteModule);
const { pgcrypto } = require(join(dirname(require.resolve(pgliteModule)), 'contrib/pgcrypto.cjs'));
const db = new PGlite({ extensions: { pgcrypto } });
const migrations = new URL('../../../../supabase/migrations/', import.meta.url);
const tenant = '11111111-1111-4111-8111-111111111111';
const branchA = '22222222-2222-4222-8222-222222222201';
const branchB = '22222222-2222-4222-8222-222222222202';
const bar = '33333333-3333-4333-8333-333333333333';
const owner = '33333333-3333-4333-8333-333333333334';
const receiptDate = '2026-12-10';
const date = '2026-12-11';
const out = [{ material_id: 930001, out_qty: 2, out_confirmed: true }];
const receipt = {
  material_id: 930001,
  out_qty: 0,
  out_confirmed: true,
  zero_activity_confirmed: true,
};

const sql = async (name) => db.exec(await readFile(new URL(name, migrations), 'utf8'));
const as = async (user) => db.exec(`RESET ROLE; SET request.jwt.claim.sub = '${user}'; SET ROLE authenticated`);
const reset = async () => db.exec("RESET ROLE; SET request.jwt.claim.sub = ''");
const save = async (items, closing, location = 'RESTO', day = date, branch = branchA) => (
  await db.query('SELECT public.save_daily_inventory_atomic_v14($1,$2,$3,$4,$5,$6) AS result',
    [tenant, branch, day, location, JSON.stringify(items), closing])
).rows[0].result;
const snapshot = async () => (await db.query(`
  SELECT
    (SELECT jsonb_agg(to_jsonb(x) ORDER BY x.id) FROM public.daily_inventories x WHERE x.tenant_id=$1) AS headers,
    (SELECT jsonb_agg(to_jsonb(x) ORDER BY x.id) FROM public.daily_inventory_items x WHERE x.tenant_id=$1) AS details,
    (SELECT jsonb_agg(to_jsonb(x) ORDER BY x.id) FROM public.materials x WHERE x.tenant_id=$1) AS materials,
    (SELECT jsonb_agg(to_jsonb(x) ORDER BY x.expired_date,x.id) FROM public.material_batches x WHERE x.tenant_id=$1) AS lots,
    (SELECT jsonb_agg(to_jsonb(x) ORDER BY x.id) FROM public.transactions x WHERE x.tenant_id=$1) AS ledger,
    (SELECT jsonb_agg(to_jsonb(x) ORDER BY x.id) FROM public.waste_logs x WHERE x.tenant_id=$1) AS waste,
    (SELECT jsonb_agg(to_jsonb(x) ORDER BY x.id) FROM public.material_lot_movements_v4 x WHERE x.tenant_id=$1) AS movements,
    (SELECT jsonb_agg(to_jsonb(x) ORDER BY x.material_id,x.location) FROM public.material_open_lot_state x WHERE x.tenant_id=$1) AS open_lots
`, [tenant])).rows[0];
const dailyOut = (state) => state.ledger.filter((row) => row.source_module === 'daily_inventory' && row.date === date);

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
  await sql('20261116000000_barventis_final_consolidated_v13.sql');
  await sql('20261211000000_daily_inventory_atomic_closing_v14.sql');
  await sql('20261214000000_align_waste_log_source_types.sql');
  await sql('20261214010000_preserve_stock_quantity_precision.sql');
  await sql('20261214010010_align_material_stock_units.sql');
  await sql('20261214010100_expected_usage_by_sales_date.sql');
  await sql('20261214010200_commit_esb_sales_import.sql');
  await db.exec(`
    INSERT INTO public.tenants (id,name) VALUES ('${tenant}','Closing FEFO QA');
    INSERT INTO public.branches (id,tenant_id,code,name) VALUES
      ('${branchA}','${tenant}','QA-A','Cabang A'),
      ('${branchB}','${tenant}','QA-B','Cabang B');
    INSERT INTO public.users (id,tenant_id,branch_id,role) VALUES
      ('${bar}','${tenant}','${branchA}','Bar'),
      ('${owner}','${tenant}','${branchA}','Owner');
    INSERT INTO public.materials (
      id,tenant_id,branch_id,name,unit,category,is_active,qty_resto,qty_central,expiry_tracking_enabled
    ) VALUES
      (930001,'${tenant}','${branchA}','Sirup QA','pcs','BAHAN',true,0,0,true),
      (930002,'${tenant}','${branchB}','Material B','pcs','BAHAN',true,8,0,false);
  `);

  await as(bar);
  const restoReceipt = await save([{
    ...receipt,
    manual_in_qty: 4,
    manual_in_lots: [
      { lot_key: 'resto-later', expiry_date: '2027-03-01', qty: 2 },
      { lot_key: 'resto-sooner', expiry_date: '2027-02-01', qty: 2 },
    ],
  }], true, 'RESTO', receiptDate);
  assert.equal(restoReceipt.status, 'verified');
  const centralReceipt = await save([{
    ...receipt,
    manual_in_qty: 5,
    manual_in_lots: [{ lot_key: 'central', expiry_date: '2027-01-01', qty: 5 }],
  }], true, 'CENTRAL', receiptDate);
  assert.equal(centralReceipt.status, 'verified');
  assert.equal((await save(out, false)).status, 'draft');
  await reset();

  // Represent waste and production already recorded by their own workflows.
  await db.exec(`
    UPDATE public.materials SET qty_resto=3 WHERE id=930001;
    UPDATE public.material_batches SET qty_resto=1
      WHERE material_id=930001 AND expired_date='2027-02-01';
    INSERT INTO public.transactions (tenant_id,branch_id,date,material_id,type,location,qty,source_module)
    VALUES
      ('${tenant}','${branchA}','${date}',930001,'WASTE','RESTO',-0.5,'waste_log'),
      ('${tenant}','${branchA}','${date}',930001,'OUT','RESTO',-0.5,'production');
  `);
  const draft = await snapshot();
  assert.equal(draft.materials[0].qty_resto, 3);
  assert.deepEqual(draft.lots.map((lot) => [lot.qty_resto, lot.qty_central]), [[0, 5], [1, 0], [2, 0]]);
  assert(draft.lots.every((lot) => lot.branch_id === branchA && lot.lot_qty_verified));

  await db.exec('BEGIN');
  await as(bar);
  assert.equal((await save(out, true)).status, 'verified');
  await reset();
  const oldClose = await snapshot();
  assert.equal(oldClose.materials[0].qty_resto, 1);
  assert.deepEqual(oldClose.lots.map((lot) => lot.qty_resto), [0, 1, 2]);
  assert.equal(oldClose.movements, null);
  await db.exec('ROLLBACK');
  assert.deepEqual(await snapshot(), draft);

  await sql('20261214010300_restore_daily_inventory_fefo_out.sql');
  await db.exec('BEGIN');
  await as(bar);
  const postedWaste = (await db.query(
    'SELECT public.atomic_record_waste_v2($1,$2,$3,$4,$5,$6,$7,$8,$9) AS result',
    [tenant, 930001, 0.5, 'WASTE', 'RESTO', date, 'QA actual waste path', bar, 'qa-eod-fefo-waste'],
  )).rows[0].result;
  assert.equal(postedWaste.success, true);
  await reset();
  const actualWasteState = await snapshot();
  assert.equal(actualWasteState.materials[0].qty_resto, 2.5);
  assert.deepEqual(actualWasteState.lots, draft.lots);
  assert.equal(actualWasteState.waste[0].quantity, 0.5);
  assert.equal(actualWasteState.ledger.find((row) => row.id === postedWaste.transaction_id).qty, -0.5);
  await db.exec('SAVEPOINT before_eod');
  await as(bar);
  await assert.rejects(save(out, true), /Saldo lot dan master material 930001 tidak cocok/);
  await db.exec('ROLLBACK TO SAVEPOINT before_eod');
  await reset();
  assert.deepEqual(await snapshot(), actualWasteState);
  await db.exec('ROLLBACK');
  assert.deepEqual(await snapshot(), draft);

  await as(bar);
  await assert.rejects(save([{ material_id: 930002, out_qty: 1, out_confirmed: true }], true, 'RESTO', date, branchB),
    { code: '42501' });
  await reset();
  assert.deepEqual(await snapshot(), draft);

  await db.exec(`
    UPDATE public.material_batches SET qty_resto=1.0001
      WHERE material_id=930001 AND expired_date='2027-02-01';
  `);
  const mismatch = await snapshot();
  await as(bar);
  await assert.rejects(save(out, true), /Saldo lot dan master material 930001 tidak cocok/);
  await reset();
  assert.deepEqual(await snapshot(), mismatch);
  await db.exec(`
    UPDATE public.material_batches SET qty_resto=1
      WHERE material_id=930001 AND expired_date='2027-02-01';
    CREATE FUNCTION public.qa_fail_second_fefo_lot() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF EXISTS (
        SELECT 1 FROM public.material_lot_movements_v4 AS movement
        WHERE movement.daily_inventory_item_id=NEW.daily_inventory_item_id
          AND movement.movement_type='EOD_OUT' AND movement.reversed_at IS NULL
      ) AND (SELECT qty_resto FROM public.materials WHERE id=930001)=1
        AND EXISTS (SELECT 1 FROM public.transactions
          WHERE source_module='daily_inventory' AND date='${date}' AND qty=-2) THEN
        RAISE EXCEPTION 'QA: first lot, master and ledger changed before second lot failed';
      END IF;
      RETURN NEW;
    END;
    $$;
    CREATE TRIGGER qa_fail_second_fefo_lot BEFORE INSERT ON public.material_lot_movements_v4
    FOR EACH ROW EXECUTE FUNCTION public.qa_fail_second_fefo_lot();
  `);
  const beforeFailure = await snapshot();
  await as(bar);
  await assert.rejects(save(out, true), { message: 'QA: first lot, master and ledger changed before second lot failed' });
  await reset();
  assert.deepEqual(await snapshot(), beforeFailure);
  await db.exec('DROP TRIGGER qa_fail_second_fefo_lot ON public.material_lot_movements_v4');

  await as(bar);
  const close = await save(out, true);
  assert.equal(close.status, 'verified');
  await reset();
  const closed = await snapshot();
  assert.equal(closed.materials[0].qty_resto, 1);
  assert.equal(closed.materials[0].qty_central, 5);
  assert.deepEqual(closed.materials[1], beforeFailure.materials[1]);
  assert.deepEqual(closed.lots.map((lot) => [lot.qty_resto, lot.qty_central]), [[0, 5], [0, 0], [1, 0]]);
  assert.deepEqual(closed.lots.map((lot) => lot.quantity), [5, 2, 2]);
  assert.deepEqual(dailyOut(closed).map((row) => [row.type, row.qty, row.branch_id]), [['OUT', -2, branchA]]);
  assert.deepEqual(closed.movements.map((movement) => [
    movement.batch_id, movement.movement_type, movement.movement_qty, movement.branch_id, movement.location,
  ]), [
    [beforeFailure.lots[1].id, 'EOD_OUT', -1, branchA, 'RESTO'],
    [beforeFailure.lots[2].id, 'EOD_OUT', -1, branchA, 'RESTO'],
  ]);
  assert.deepEqual(closed.ledger.filter((row) => ['waste_log', 'production'].includes(row.source_module)),
    beforeFailure.ledger.filter((row) => ['waste_log', 'production'].includes(row.source_module)));
  assert.equal(closed.headers.find((header) => header.id === close.inventory_id).verified_by, bar);

  await as(bar);
  await assert.rejects(save(out, true), /sudah terkunci/);
  await reset();
  assert.deepEqual(await snapshot(), closed);

  await as(owner);
  const reopened = (await db.query(
    'SELECT public.reopen_daily_inventory_session_v4($1,$2,$3,$4) AS result', [tenant, date, 'RESTO', owner],
  )).rows[0].result;
  assert.equal(reopened.inventory_id, close.inventory_id);
  assert.equal(reopened.status, 'draft');
  await reset();
  const reversed = await snapshot();
  assert.equal(reversed.materials[0].qty_resto, 3);
  assert.deepEqual(reversed.lots.map((lot) => lot.qty_resto), [0, 1, 2]);
  assert(reversed.movements.every((movement) => movement.reversed_at !== null));
  assert(dailyOut(reversed).every((row) => row.is_reversed));

  await as(bar);
  assert.equal((await save(out, true)).status, 'verified');
  await reset();
  const reclosed = await snapshot();
  assert.deepEqual(reclosed.lots.map((lot) => lot.qty_resto), [0, 0, 1]);
  assert.deepEqual(reclosed.movements.map((movement) => movement.id), closed.movements.map((movement) => movement.id));
  assert(reclosed.movements.every((movement) => movement.reversed_at === null));
  assert.deepEqual(dailyOut(reclosed).map((row) => [row.id, row.qty, row.is_reversed]),
    dailyOut(closed).map((row) => [row.id, row.qty, row.is_reversed]));

  await as(owner);
  const nonLotClose = await save([{ material_id: 930002, out_qty: 2, out_confirmed: true }], true, 'RESTO', date, branchB);
  assert.equal(nonLotClose.status, 'verified');
  await reset();
  const withNonLotClose = await snapshot();
  assert.equal(withNonLotClose.materials[1].qty_resto, 6);
  assert.deepEqual(withNonLotClose.lots, reclosed.lots);
  assert.deepEqual(withNonLotClose.movements, reclosed.movements);

  console.log(JSON.stringify({
    status: 'PASS',
    beforeMigration: { master: 1, lots: 3 },
    afterMigration: { master: 1, lots: 1, ledgerOut: -2, perLot: [-1, -1] },
    priorReceiptLots: draft.lots.length, partialFailureRolledBack: true, mismatchRolledBack: true,
    duplicateRejected: true, otherLocationAndBranchPreserved: true, prepostedConsumptionPreserved: true,
    reopenAndRecloseReuseMovements: true, nonLotClosingPreserved: true,
    upstreamWasteGap: {
      status: 'REPRODUCED',
      afterWasteBeforeEod: { master: 2.5, lots: 3 },
      closingRejectedAndDraftSnapshotPreserved: true,
    },
  }, null, 2));
} catch (error) {
  console.error(error.stack?.split('\n').slice(0, 6).join('\n'), error.code, error.where);
  process.exitCode = 1;
} finally {
  await db.close();
}
