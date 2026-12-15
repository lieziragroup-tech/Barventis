import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { PGlite } = require(process.env.BARVENTIS_PGLITE_MODULE || '@electric-sql/pglite');
const migrations = new URL('../../../../supabase/migrations/', import.meta.url);
const db = new PGlite();
const tenant = '11111111-1111-4111-8111-111111111111';
const branch = '22222222-2222-4222-8222-222222222222';
const unrelatedBranch = '33333333-3333-4333-8333-333333333333';

try {
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;
    CREATE TABLE public.materials (
      id bigint PRIMARY KEY, tenant_id uuid, branch_id uuid, unit text, full_pack text,
      qty_resto numeric(16,2), qty_central numeric(16,2)
    );
    CREATE TABLE public.transactions (qty numeric(16,2));
    CREATE TABLE public.daily_inventory_items (
      out_qty numeric(16,3), closing_qty numeric(16,3), system_qty numeric(16,3)
    );
    CREATE TABLE public.unit_conversions (
      material_id bigint, tenant_id uuid, branch_id uuid, from_unit text, to_unit text, factor numeric
    );
    CREATE VIEW public.v_inventory_variance WITH (security_invoker=true) AS
      SELECT closing_qty-system_qty AS gap FROM public.daily_inventory_items;
    CREATE VIEW public.v_item_usage AS SELECT out_qty FROM public.daily_inventory_items;
    COMMENT ON VIEW public.v_inventory_variance IS 'QA comment';
    GRANT SELECT ON public.v_item_usage TO authenticated;
    INSERT INTO public.daily_inventory_items VALUES (2.0, 1.0, 2.0);
    INSERT INTO public.materials VALUES
      (1,'${tenant}','${branch}','pck','pck = 1000 gr',1,0),
      (2,'${tenant}','${branch}','btl','btl = 750 ml',1,0),
      (3,'${tenant}','${branch}','gr','gr = 1 gr',1,0),
      (4,'${tenant}','${branch}','g','1000 ml',1,0),
      (5,'${tenant}','${branch}','btl','1 L',1,0);
    INSERT INTO public.unit_conversions VALUES
      (4,'${tenant}','${branch}','gr','ml',2),
      (4,'${tenant}','${unrelatedBranch}','gr','ml',99);
  `);
  for (const file of [
    '20261214010000_preserve_stock_quantity_precision.sql',
    '20261214010010_align_material_stock_units.sql'
  ]) {
    await db.exec(await readFile(new URL(file, migrations), 'utf8'));
  }
  const scalar = async (sql, values) => (await db.query(sql, values)).rows[0].value;
  const stock = (id, qty, unit) => scalar('SELECT public.convert_material_qty_to_stock_unit_v3($1,$2,$3,$4) AS value', [tenant, id, qty, unit]);

  assert.equal(await stock(1, 1, 'g'), '0.0010');
  assert.equal(await stock(1, 0.25, 'pack'), '0.2500');
  assert.equal(await stock(1, 250, 'gram'), '0.2500');
  assert.equal(await stock(2, 250, 'ml'), '0.3333');
  assert.equal(await stock(3, 250, 'grams'), '250.0000');
  assert.equal(await stock(4, 1, 'ml'), '2.0000');
  assert.equal(await stock(5, 1000, 'ml'), '1.0000');
  assert.equal(Number(await scalar('SELECT public.stock_units_per_pack_v3($1,4) AS value', [tenant])), 2000);
  await assert.rejects(stock(2, 100, 'gr'), /Konversi satuan/);
  await assert.rejects(stock(2, 0.001, 'ml'), /terlalu kecil/);

  await db.exec(`INSERT INTO public.unit_conversions VALUES (1,'${tenant}','${branch}','gr','pck',2000);`);
  await assert.rejects(stock(1, 250, 'gr'), /tidak konsisten/);
  await db.exec('UPDATE public.materials SET qty_resto=0.999 WHERE id=1; INSERT INTO public.transactions VALUES (-0.001);');
  assert.equal(await scalar('SELECT qty_resto AS value FROM public.materials WHERE id=1'), '0.9990');
  assert.equal(await scalar('SELECT qty AS value FROM public.transactions'), '-0.0010');
  assert.equal(Number(await scalar('SELECT gap AS value FROM public.v_inventory_variance')), -1);
  assert.equal(await scalar("SELECT obj_description('public.v_inventory_variance'::regclass) AS value"), 'QA comment');
  assert.equal(await scalar("SELECT has_table_privilege('authenticated','public.v_item_usage','SELECT') AS value"), true);
  assert.equal(await scalar("SELECT has_table_privilege('anon','public.v_item_usage','SELECT') AS value"), false);
  console.log('PASS quantity precision, view data and ACL, pack/direct parity, aliases, scoped conversion, conflicts and fractional rounding.');
} finally {
  await db.close();
}
