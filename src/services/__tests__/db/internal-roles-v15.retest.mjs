import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { resolveInternalRole, TENANT_ASSIGNABLE_ROLES } from '../../modules/internalRoles.js';

const require = createRequire(import.meta.url);
const modulePath = process.env.BARVENTIS_PGLITE_MODULE || '@electric-sql/pglite';
const { PGlite } = require(modulePath);
const { pgcrypto } = require(join(dirname(require.resolve(modulePath)), 'contrib/pgcrypto.cjs'));
const db = new PGlite({ extensions:{pgcrypto} });
const migration = name => readFile(new URL(`../../../../supabase/migrations/${name}`, import.meta.url),'utf8').then(s => db.exec(s));
const tenant = '11111111-1111-4111-8111-111111111111';
const id = i => `10000000-0000-4000-8000-${String(i).padStart(12,'0')}`;
const [a,b,c,head,bar,central,purchasing,other,legacy,finance,owner,superadmin] = Array.from({length:12}, (_,i)=>id(i+1));
const auth = async (actor) => db.exec(`RESET ROLE; SET ROLE authenticated; SET request.jwt.claim.sub = '${actor || ''}';`);
const admin = async () => db.exec("RESET ROLE; SET request.jwt.claim.sub = '';");
const one = async (sql,args) => (await db.query(sql,args)).rows[0];
const results = {};
const run = async (tc, task) => {
  try { results[tc] = await task() || {status:'PASS'}; }
  catch (err) { results[tc]={status:'FAIL', message:err.message, sqlstate:err.code, where:err.where}; }
  await admin();
};
const partial = evidence => ({status:'PARTIAL',evidence});
const request = branch => one(`INSERT INTO transactions(tenant_id,branch_id,date,material_id,type,location,qty,amount)
  VALUES ($1,$2,current_date,910001,'TRANSFER_REQUEST','RESTO',2,0) RETURNING *`, [tenant,branch]);
const send = async req => (await one(`SELECT to_jsonb(dispatch_branch_shipment_v15($1,NULL,'[]',NULL,$2)) AS row`,[c,req])).row;
const ship = async () => (await one(`SELECT to_jsonb(dispatch_branch_shipment_v15($1,$2,'[{"material_id":910003,"qty":2}]','Tes')) AS row`,[c,a])).row;
const proof = async (sh, receiver = bar) => {
  const path=`${tenant}/${a}/${sh.id}/${receiver}/photo`;
  await db.query("INSERT INTO storage.objects(id,bucket_id,name) VALUES (gen_random_uuid(),'branch-receipts',$1)",[path]);
  return path;
};
const receive = async (sh, item, path) => (await one(`SELECT to_jsonb(receive_branch_shipment_v15($1,$2,$3)) AS row`,[sh.id,JSON.stringify([{id:item,qty_received:2}]),path])).row;
const balance = async () => Number((await one('SELECT qty_resto FROM materials WHERE id=910001')).qty_resto);
const makePo = async (status='DRAFT',wf='ON_CHECKED') => {
  await admin();
  const row=await one(`INSERT INTO invoices(tenant_id,branch_id,invoice_no,supplier,date,total,status,location,workflow_status,approval_status)
    VALUES($1,$2,gen_random_uuid()::text,'Supplier QA',current_date,20,$3,'RESTO',$4,$4) RETURNING id`,[tenant,a,status,wf]);
  await db.query('INSERT INTO invoice_items(invoice_id,tenant_id,branch_id,material_id,qty,unit_price) VALUES($1,$2,$3,910001,2,10)',[row.id,tenant,a]);
  return row.id;
};
const receivePo = async id => (await one(`SELECT to_jsonb(receive_purchase_order_v15($1,$2,current_date,'{"photo":"fixture-proof"}','[{"material_id":910001,"unit_price":12}]')) AS row`,[id,tenant])).row;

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
    INSERT INTO tenants(id,name) VALUES ('${tenant}','QA v15');
    INSERT INTO branches(id,tenant_id,name,is_central) VALUES ('${a}','${tenant}','BSD',false),('${b}','${tenant}','Kasuna',false),('${c}','${tenant}','Gudang',true);
    INSERT INTO users(id,tenant_id,branch_id,role,sub_role,name) VALUES
      ('${head}','${tenant}','${a}','Bar','HEAD_BAR','Head QA'),
      ('${bar}','${tenant}','${a}','Bar',NULL,'Bar QA'),
      ('${central}','${tenant}','${c}','Central',NULL,'Central QA'),
      ('${purchasing}','${tenant}','${c}','Purchasing',NULL,'Purchasing QA'),
      ('${other}','${tenant}','${b}','Bar','HEAD_BAR','Head Kasuna'),
      ('${legacy}','${tenant}','${a}','Staff',NULL,'Staff QA'),
      ('${finance}','${tenant}','${c}','Finance',NULL,'Finance lama'),
      ('${owner}','${tenant}','${a}','Owner',NULL,'Owner QA'),
      ('${superadmin}','${tenant}','${a}','SuperAdmin',NULL,'Superadmin QA');
    INSERT INTO materials(id,tenant_id,branch_id,name,unit,category,qty_resto,qty_central,price) VALUES
      (910001,'${tenant}','${a}','Produk QA','pcs','Bahan',0,0,10),
      (910003,'${tenant}','${c}','Produk QA','pcs','Bahan',0,50,10);
    CREATE TABLE public.berita_acara_documents (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid, branch_id uuid,
      period_month text, status text, created_by uuid, submitter_name text
    );
    GRANT USAGE ON SCHEMA public, storage, auth TO authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
    GRANT SELECT,INSERT ON storage.objects TO authenticated;
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
  `);
  await migration('20261211000001_internal_roles_po_and_receipts.sql');
  await migration('20261213000000_central_flow_readiness.sql');
  let req, sh, item, path, before, sh2, item2, path2, po;
  const createFixture = async () => {
    await auth(central);
    const shipment=await ship();
    await admin();
    const row=await one('SELECT id FROM inter_branch_transfer_items WHERE transfer_id=$1',[shipment.id]);
    return [shipment,row.id,await proof(shipment)];
  };
  await run('ROLE-01', async () => {
    const source=await readFile(new URL('../../../App.jsx',import.meta.url),'utf8');
    assert.match(source,/if \(!isAuthenticated \|\| !activeUser\) return <Navigate to="\/login" replace \/>/);
    return partial('Guard /login terpasang dalam kode. Browser live kandidat belum diuji.');
  });
  await run('ROLE-02', () => {
    assert.deepEqual(TENANT_ASSIGNABLE_ROLES.map(([,label])=>label),['Owner','Head Bar','Bar','Central','Purchasing']);
    assert.equal(resolveInternalRole({role:'SuperAdmin'}),'Super Admin');
    return partial('Daftar opsi Owner dan normalisasi Superadmin diperiksa; form live belum diuji.');
  });
  await run('ROLE-03', async () => {
    await auth(owner);
    assert.equal((await one('SELECT internal_actor_role() AS role')).role,'owner');
    await auth(superadmin);
    assert.equal((await one('SELECT internal_actor_role() AS role')).role,'superadmin');
    return partial('Identitas kedua role dikenali, aksi SaaS dan penerimaan laporan belum diuji.');
  });
  await run('ROLE-04', async () => {
    await db.query("INSERT INTO berita_acara_documents(tenant_id,branch_id,period_month,status,created_by) VALUES($1,$2,'2026-12','SUBMITTED',$3)",[tenant,b,other]);
    await auth(head);
    assert.equal((await db.query('SELECT * FROM berita_acara_documents WHERE tenant_id=$1 AND branch_id=$2',[tenant,b])).rows.length,0);
  });
  await run('ROLE-05', async () => {
    await auth(legacy);
    assert.equal((await one('SELECT internal_actor_role() AS role')).role,null);
    await assert.rejects(request(a),{code:'42501'});
    assert.equal(resolveInternalRole({role:'Staff'}),null);
  });
  await run('REQ-01', async () => {
    await auth(head);
    req=await request(a);
    assert.equal(req.created_by,head);
    assert.equal(req.branch_id,a);
  });
  await run('REQ-02', async () => {
    await auth(bar);
    await assert.rejects(request(a),{code:'42501'});
  });
  await run('REQ-03', async () => {
    await auth(head);
    await assert.rejects(request(b),{code:'42501'});
  });
  await run('SHIP-01', async () => {
    await auth(central);
    sh=await send(req.id);
    assert.equal(sh.status,'DISPATCHED');
    assert.equal(sh.to_branch_id,a);
    assert.equal(sh.request_transaction_id,req.id);
    assert.equal((await send(req.id)).id,sh.id);
    await admin();
    item=(await one('SELECT id FROM inter_branch_transfer_items WHERE transfer_id=$1',[sh.id])).id;
    path=await proof(sh, head);
    assert.equal(Number((await one('SELECT qty_central FROM materials WHERE id=910003')).qty_central),48);
    return partial('Kiriman dan ledger stok tercatat atomik. Bukti visual pengiriman bukan bagian dari fixture ini.');
  });
  await run('RECV-01', async () => {
    before=await balance();
    await auth(head);
    const r=await receive(sh,item,path);
    assert.equal(r.receiver_name,'Head QA');
    assert.equal(r.status,'RECEIVED');
    await admin();
    assert.equal(await balance(),before+2);
  });
  await run('RECV-02', async () => {
    [sh2,item2,path2]=await createFixture();
    before=await balance();
    await auth(bar);
    const r=await receive(sh2,item2,path2);
    assert.equal(r.receiver_name,'Bar QA');
    assert.equal(r.receiver_id,bar);
    await admin();
    assert.equal(await balance(),before+2);
  });
  await run('RECV-03', async () => {
    const [shipment,it,uri]=await createFixture();
    const qty=await balance();
    await auth(other);
    assert.equal(await one('SELECT id FROM inter_branch_transfers WHERE id=$1',[shipment.id]),undefined);
    await assert.rejects(receive(shipment,it,uri),{code:'42501'});
    await admin();
    assert.equal(await balance(),qty);
    assert.equal((await one('SELECT status FROM inter_branch_transfers WHERE id=$1',[shipment.id])).status,'DISPATCHED');
  });
  await run('RECV-04', async () => {
    const qty=await balance();
    await auth(head);
    assert.equal((await receive(sh2,item2,path2)).receiver_id,bar);
    await admin();
    assert.equal(await balance(),qty);
    return partial('Retry lintas identitas tidak memposting ulang. Dua koneksi paralel belum dijalankan.');
  });
  await run('RECV-05', async () => {
    const [shipment,it]=await createFixture();
    const qty=await balance();
    await auth(bar);
    await assert.rejects(receive(shipment,it,null),/Bukti penerimaan/);
    await admin();
    assert.equal(await balance(),qty);
    assert.equal((await one('SELECT receiver_id FROM inter_branch_transfers WHERE id=$1',[shipment.id])).receiver_id,null);
  });
  await run('RECV-06', async () => {
    await auth(head);
    const row=await one('SELECT receiver_name,receipt_photo_url FROM inter_branch_transfers WHERE id=$1',[sh2.id]);
    assert.equal(row.receiver_name,'Bar QA');
    assert.equal(row.receipt_photo_url,path2);
  });
  await run('PO-01', async () => {
    po=await makePo();
    await auth(purchasing);
    assert.equal((await one('SELECT id FROM invoices WHERE id=$1',[po])).id,po);
    const review=await one("UPDATE invoices SET supplier='Supplier revisi QA' WHERE id=$1 RETURNING supplier",[po]);
    assert.equal(review.supplier,'Supplier revisi QA');
    return partial('Purchasing dapat membaca PO cabang dan mengubah supplier pada fixture. Tindakan supplier dan koordinasi antar-role melalui UI belum diuji.');
  });
  await run('PO-02', async () => {
    await auth(purchasing);
    await assert.rejects(request(a),{code:'42501'});
    await assert.rejects(receivePo(po),{code:'42501'});
    await admin();
    await auth(bar);
    const row=await receivePo(po);
    assert.equal(row.receipt_actor_id,bar);
    assert.equal(row.receipt_actor_name,'Bar QA');
    assert.equal(row.actual_receipt_total,24);
    assert.equal(row.price_adjusted_on_receipt,true);
  });
  await run('PO-03', async () => {
    const qty=await balance();
    const rejected=await makePo('CANCELLED','REJECTED');
    await auth(purchasing);
    const accepted=await one("SELECT (finish_purchase_order_v15($1)).*",[po]);
    const closed=await one("SELECT (finish_purchase_order_v15($1)).*",[rejected]);
    assert.equal(accepted.workflow_status,'COMPLETED');
    assert.equal(accepted.receipt_actor_id,bar);
    assert.equal(closed.workflow_status,'CLOSED_REJECTED');
    await admin();
    assert.equal(await balance(),qty);
  });
  await run('PO-04', async () => {
    await auth(finance);
    assert.equal((await one('SELECT internal_actor_role() AS role')).role,'purchasing');
    assert.equal((await one('SELECT id,name FROM users WHERE id=auth.uid()')).name,'Finance lama');
  });
  await run('RPT-01', async () => {
    await auth(head);
    const report=await one("INSERT INTO berita_acara_documents(tenant_id,branch_id,period_month,status,created_by,submitter_name) VALUES($1,$2,'2026-12','SUBMITTED',$3,'Head QA') RETURNING id",[tenant,a,head]);
    await auth(owner);
    const visible=await one('SELECT branch_id,submitter_name,status FROM berita_acara_documents WHERE id=$1',[report.id]);
    assert.deepEqual(visible,{branch_id:a,submitter_name:'Head QA',status:'SUBMITTED'});
  });
  await run('WEB-01', async () => {
    const source=await readFile(new URL('../../../App.jsx',import.meta.url),'utf8');
    for(const [main,excel] of [['cost-report','excel-cost-control'],['procurement','excel-pembelian-harian'],['pricing-cogs','excel-cogs-beverage'],['daily-inventory','excel-daily-bahan'],['opname-assets','excel-so-central']]) {
      const guard = name => source.match(new RegExp(`path="${name}" element=\\{\\s*<ProtectedRoute allowedRoles=\\{(\\w+)\\}`))?.[1];
      assert.ok(guard(main));
      assert.equal(guard(main),guard(excel));
    }
    return partial('Kelima pasangan memakai daftar guard yang sama; belum dijalankan pada browser kandidat.');
  });
  await run('UPG-01', () => {
    for (const role of ['Kitchen','Service']) assert.equal(resolveInternalRole({role}),null);
    return partial('Role upgrade ditolak resolver frontend; sesi login staging belum tersedia.');
  });
  await run('SHIP-01-CENTRAL-SOURCE', async () => {
    const pending = await request(a);
    const targetBefore = await balance();
    await db.query('UPDATE materials SET qty_central=40 WHERE id=910001');
    await db.query('UPDATE materials SET qty_central=0 WHERE id=910003');
    await auth(central);
    const lookup = () => one("SELECT r AS row FROM list_pending_branch_requests_v15() AS r WHERE (r->>'id')::bigint=$1",[pending.id]);
    const notReady = (await lookup()).row;
    assert.equal(notReady.central_readiness,'INSUFFICIENT_STOCK');
    assert.equal(notReady.materials.qty_central,0);
    await assert.rejects(send(pending.id),/Saldo gudang Central tidak cukup/);
    await admin();
    assert.equal((await one('SELECT count(*)::int AS n FROM inter_branch_transfers WHERE request_transaction_id=$1',[pending.id])).n,0);
    assert.equal(await balance(), targetBefore);
    await db.query('UPDATE materials SET qty_central=2 WHERE id=910003');
    await auth(central);
    assert.equal((await lookup()).row.central_readiness,'READY');
    const sent = await send(pending.id);
    assert.equal((await send(pending.id)).id,sent.id);
    assert.equal(await lookup(),undefined);
    await admin();
    assert.equal(Number((await one('SELECT qty_central FROM materials WHERE id=910003')).qty_central),0);
    const posting = await one("SELECT count(*)::int AS n, sum(qty)::int AS qty FROM transactions WHERE source_module='inter_branch_dispatch' AND source_record_id=$1",[sent.id]);
    assert.deepEqual(posting,{n:1,qty:-2});
    assert.equal(await balance(),targetBefore);
  });
  await run('PO-01-CENTRAL-FLOW', async () => {
    const makeCentral = async (workflow = 'IN_ORDER') => {
      const inv = await one(`INSERT INTO invoices(tenant_id,branch_id,invoice_no,supplier,date,total,status,location,workflow_status,approval_status)
        VALUES($1,$2,gen_random_uuid()::text,'Supplier QA',current_date,20,'SENT','CENTRAL',$3,$3) RETURNING id`,[tenant,a,workflow]);
      const line = await one('INSERT INTO invoice_items(invoice_id,tenant_id,branch_id,material_id,qty,unit_price) VALUES($1,$2,$3,910001,2,10) RETURNING id',[inv.id,tenant,a]);
      return [inv.id,line.id];
    };
    const [invoice, itemId] = await makeCentral();
    const [rejected] = await makeCentral();
    const [onReview] = await makeCentral('ON_REVIEW');
    const [unmapped] = await makeCentral();
    await db.query("INSERT INTO materials(id,tenant_id,branch_id,name,unit,category) VALUES (910004,$1,$2,'QA tanpa padanan','pcs','Bahan')",[tenant,a]);
    await db.query('INSERT INTO invoice_items(invoice_id,tenant_id,branch_id,material_id,qty,unit_price) VALUES($1,$2,$3,910004,1,10)',[unmapped,tenant,a]);
    const resto = await makePo();
    const tenantOther = id(80);
    const warehouseOther = id(81);
    const otherCentral = id(82);
    await db.query('INSERT INTO tenants(id,name) VALUES($1,$2)',[tenantOther,'Tenant pembanding']);
    await db.query("INSERT INTO branches(id,tenant_id,name,is_central) VALUES($1,$2,'Gudang pembanding',true)",[warehouseOther,tenantOther]);
    await db.query("INSERT INTO users(id,tenant_id,branch_id,role,name) VALUES($1,$2,$3,'Central','Gudang pembanding')",[otherCentral,tenantOther,warehouseOther]);
    const centralBefore = Number((await one('SELECT qty_central FROM materials WHERE id=910003')).qty_central);
    const requestBranchBefore = Number((await one('SELECT qty_central FROM materials WHERE id=910001')).qty_central);
    const lookup = id => one('SELECT id, branch_id, invoice_items FROM list_central_purchase_orders_v16() WHERE id=$1',[id]);
    const check = (id, workflow='ON_CHECKED', lines=null, reason=null) => one(
      "SELECT to_jsonb(check_central_purchase_order_v16($1,$2,'QA','fixture-proof',$3,$4)) AS row",
      [id,workflow,lines && JSON.stringify(lines),reason]);
    const accept = id => one(`SELECT to_jsonb(receive_purchase_order_v15($1,$2,current_date,'{"photo":"fixture-proof"}','[]')) AS row`,[id,tenant]);
    await auth(otherCentral);
    assert.equal(await lookup(invoice),undefined);
    await assert.rejects(accept(invoice),{code:'42501'});
    await auth(bar);
    assert.equal(await lookup(invoice),undefined);
    await auth(central);
    const listed = await lookup(invoice);
    assert.equal(listed.branch_id,a);
    assert.equal(Number(listed.invoice_items[0].id),Number(itemId));
    assert.equal(listed.invoice_items[0].materials.name,'Produk QA');
    assert.equal(await lookup(resto),undefined);
    await assert.rejects(accept(onReview),/PO belum siap diterima/);
    await assert.rejects(check(onReview),/Perubahan status PO Central tidak valid/);
    await check(unmapped);
    await assert.rejects(accept(unmapped),/memerlukan satu padanan/);
    await admin();
    assert.equal(Number((await one('SELECT qty_central FROM materials WHERE id=910003')).qty_central),centralBefore);
    assert.equal((await one('SELECT count(*)::int AS n FROM purchase_entries WHERE invoice_id=$1',[unmapped])).n,0);
    assert.equal((await one('SELECT status FROM invoices WHERE id=$1',[unmapped])).status,'SENT');
    await auth(central);
    await check(invoice);
    await check(invoice,'ON_CHECKED',[{id:itemId,qty:3,unit_price:12}]);
    await check(rejected);
    await check(rejected,'REJECTED',null,'QA barang tidak sesuai');
    const received = (await accept(invoice)).row;
    assert.equal(received.workflow_status,'ACCEPTED');
    assert.equal(received.receipt_actor_name,'Central QA');
    assert.equal((await accept(invoice)).row.receipt_actor_id,central);
    await auth(purchasing);
    assert.equal((await one('SELECT to_jsonb(finish_purchase_order_v15($1)) AS row',[invoice])).row.workflow_status,'COMPLETED');
    assert.equal((await one('SELECT to_jsonb(finish_purchase_order_v15($1)) AS row',[rejected])).row.workflow_status,'CLOSED_REJECTED');
    await admin();
    assert.equal(Number((await one('SELECT qty_central FROM materials WHERE id=910003')).qty_central),centralBefore+3);
    assert.equal(Number((await one('SELECT qty_central FROM materials WHERE id=910001')).qty_central),requestBranchBefore);
    const posted = await one('SELECT branch_id, material_id, qty FROM transactions WHERE idempotency_key=$1',[`purchase:po-receipt:${invoice}:${itemId}`]);
    assert.equal(posted.branch_id,c);
    assert.equal(Number(posted.material_id),910003);
    assert.equal(Number(posted.qty),3);
    const purchase = await one('SELECT branch_id, count(*)::int AS n FROM purchase_entries WHERE invoice_id=$1 GROUP BY branch_id',[invoice]);
    assert.deepEqual(purchase,{branch_id:c,n:1});
    assert.equal(Number((await one("SELECT average_unit_cost FROM material_location_costs WHERE material_id=910003 AND location='CENTRAL'")).average_unit_cost),12);
    assert.equal((await one('SELECT count(*)::int AS n FROM purchase_entries WHERE invoice_id=$1',[rejected])).n,0);
  });
  await migration('20261213000001_po_staging_blockers_v17.sql');

  const createV17 = async (branch, location, workflow, material = 910001, qty = 1) => (await one(
    "SELECT to_jsonb(create_purchase_order_v17($1,$2,'Pasar QA',$3,NULL,$4)) AS row",
    [branch,location,workflow,JSON.stringify([{material_id:material,qty,unit_price:12}])]
  )).row;
  const finishV17 = async poId => (await one("SELECT to_jsonb(finish_purchase_order_v15($1)) AS row",[poId])).row;

  await run('PO-V17-NUMBER-AND-ATOMIC-CREATE', async () => {
    const tenantOther = id(80);
    const branchOther = id(81);
    const staffOther = id(83);
    const prefix = (await one("SELECT 'INV-'||to_char(now() AT TIME ZONE 'Asia/Jakarta','YYYYMMDD')||'-' AS prefix")).prefix;
    await db.query("UPDATE users SET branch_id=$1 WHERE id=$2",[b,purchasing]);
    await db.query("INSERT INTO materials(id,tenant_id,branch_id,name,unit,category) VALUES (910005,$1,$2,'Produk QA Kasuna','pcs','Bahan'),(910006,$3,$4,'QA eksternal','pcs','Bahan')",[tenant,b,tenantOther,branchOther]);
    await db.query("INSERT INTO users(id,tenant_id,branch_id,role,name) VALUES($1,$2,$3,'Purchasing','Purchasing tenant pembanding')",[staffOther,tenantOther,branchOther]);
    await db.query("INSERT INTO invoices(tenant_id,branch_id,invoice_no,location,status) VALUES ($1,$2,$3,'RESTO','DRAFT'),($1,$4,$5,'CENTRAL','DRAFT')",[tenant,a,prefix+'001',b,prefix+'999']);
    await db.exec(`CREATE FUNCTION reject_po_test_item_v17() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.qty=9 THEN RAISE EXCEPTION 'fixture item insert rollback'; END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER reject_po_test_item_v17 BEFORE INSERT ON invoice_items FOR EACH ROW EXECUTE FUNCTION reject_po_test_item_v17();`);
    await auth(head);
    await assert.rejects(db.query(`INSERT INTO invoices(tenant_id,branch_id,invoice_no,supplier,date,total,status,location,workflow_status,receipt_photo_url)
      VALUES($1,$2,gen_random_uuid()::text,'QA',current_date,1,'DRAFT','RESTO','REQUESTED','https://example.test/forged')`,[tenant,a]),{code:'42501'});
    await assert.rejects(createV17(a,'CENTRAL','ON_REVIEW'),{code:'42501'});
    await assert.rejects(createV17(a,'RESTO','REQUESTED',910005),/Bahan, kuantitas/);
    await assert.rejects(createV17(a,'RESTO','REQUESTED',910001,9),/fixture item insert rollback/);
    const outbound = await createV17(a,'RESTO','REQUESTED');
    assert.equal(outbound.invoice_no,prefix+'1000');
    assert.equal(outbound.branch_id,a);
    await auth(purchasing);
    const inbound = await createV17(b,'CENTRAL','ON_REVIEW',910005);
    assert.equal(inbound.invoice_no,prefix+'1001');
    assert.equal(inbound.branch_id,b);
    await auth(staffOther);
    assert.equal((await createV17(branchOther,'CENTRAL','ON_REVIEW',910006)).invoice_no,prefix+'001');
    await auth(bar);
    await assert.rejects(createV17(a,'RESTO','REQUESTED'),{code:'42501'});
    await admin();
    assert.equal((await one("SELECT count(*)::int AS n FROM invoices WHERE tenant_id=$1 AND invoice_no LIKE $2",[tenant,prefix+'%'])).n,4);
    assert.equal((await one('SELECT count(*)::int AS n FROM invoice_items WHERE invoice_id IN ($1,$2)',[outbound.id,inbound.id])).n,2);
    assert.equal((await one('SELECT last_number FROM po_daily_counters_v17 WHERE tenant_id=$1',[tenant])).last_number,1001);
    await db.exec('DROP TRIGGER reject_po_test_item_v17 ON invoice_items; DROP FUNCTION reject_po_test_item_v17();');
    await db.query("UPDATE users SET branch_id=$1 WHERE id=$2",[c,purchasing]);
  });

  await run('PO-V17-PRIVATE-EVIDENCE-AND-RETRY', async () => {
    const make = async () => (await one(`INSERT INTO invoices(tenant_id,branch_id,invoice_no,supplier,date,total,status,location,workflow_status,approval_status)
      VALUES($1,$2,gen_random_uuid()::text,'Supplier QA',current_date,12,'SENT','CENTRAL','ON_CHECKED','ON_CHECKED') RETURNING id`,[tenant,a])).id;
    const poId=await make();
    const wrongPo=await make();
    const rejected=await make();
    await db.query('INSERT INTO invoice_items(invoice_id,tenant_id,branch_id,material_id,qty,unit_price) VALUES($1,$2,$3,910001,1,12)',[poId,tenant,a]);
    const sourceStock = Number((await one('SELECT qty_central FROM materials WHERE id=910003')).qty_central);
    const makeName = (invoice,ownerId,kind,fileId) => `${tenant}/${invoice}/${ownerId}/${kind}/${fileId}.png`;
    const goods=makeName(poId,central,'goods',id(94));
    const note=makeName(poId,central,'delivery_note',id(95));
    const prefix = name => name && 'po-receipts/'+name;
    const record = name => db.query("INSERT INTO storage.objects(id,bucket_id,name) VALUES (gen_random_uuid(),'po-receipts',$1)",[name]);
    const check = (invoice,goodsName,noteName,workflow='ON_CHECKED') => one(
      "SELECT to_jsonb(check_central_purchase_order_v17($1,$2,'QA',$3,$4,'NOTA-QA',NULL,'QA barang tidak sesuai')) AS row",
      [invoice,workflow,prefix(goodsName),prefix(noteName)]);
    const receiveStored = () => one("SELECT to_jsonb(receive_purchase_order_v15($1,$2,current_date,'{}','[]')) AS row",[poId,tenant]);
    await auth(central);
    await assert.rejects(receiveStored(),/Bukti penerimaan PO wajib/);
    await assert.rejects(check(poId,goods,null),{code:'42501'});
    await assert.rejects(record(makeName(poId,bar,'goods',id(96))),{code:'42501'});
    await record(goods);
    await record(note);
    await assert.rejects(check(wrongPo,goods,null),{code:'42501'});
    await assert.rejects(check(poId,note,null),{code:'42501'});
    await assert.rejects(check(poId,goods,makeName(poId,central,'delivery_note',id(97))),{code:'42501'});
    const checked = (await check(poId,goods,note)).row;
    assert.equal(checked.receipt_photo_url,prefix(goods));
    assert.equal(checked.delivery_note_photo_url,prefix(note));
    await check(rejected,null,null,'REJECTED');
    await auth(bar);
    assert.equal(await one("SELECT name FROM storage.objects WHERE name=$1",[goods]),undefined);
    await auth(id(82));
    assert.equal(await one("SELECT name FROM storage.objects WHERE name=$1",[goods]),undefined);
    await auth(purchasing);
    assert.equal((await one("SELECT name FROM storage.objects WHERE name=$1",[goods])).name,goods);
    await admin();
    await db.query("DELETE FROM storage.objects WHERE bucket_id='po-receipts' AND name=$1",[goods]);
    await auth(central);
    await assert.rejects(receiveStored(),{code:'42501'});
    await record(goods);
    assert.equal((await receiveStored()).row.receipt_actor_name,'Central QA');
    assert.equal((await receiveStored()).row.receipt_photo_url,prefix(goods));
    await auth(purchasing);
    assert.equal((await finishV17(poId)).workflow_status,'COMPLETED');
    const closed = await finishV17(rejected);
    assert.equal(closed.status,'SENT');
    assert.equal(closed.workflow_status,'CLOSED_REJECTED');
    assert.equal((await finishV17(rejected)).updated_at,closed.updated_at);
    await admin();
    assert.equal(Number((await one('SELECT qty_central FROM materials WHERE id=910003')).qty_central),sourceStock+1);
    assert.equal((await one('SELECT count(*)::int AS n FROM purchase_entries WHERE invoice_id=$1',[poId])).n,1);
    assert.equal((await one('SELECT count(*)::int AS n FROM purchase_entries WHERE invoice_id=$1',[rejected])).n,0);
  });
  await migration('20261214000001_guard_admin_actions.sql');
  await run('TC-ADMIN-084-ATOMIC-BRANCH-DELETION', async () => {
    const branchToDelete = id(220);
    const actorToReassign = id(221);
    await db.query(`INSERT INTO branches(id, tenant_id, name) VALUES ($1,$2,'Cabang disposable QA')`, [branchToDelete, tenant]);
    await db.query(`INSERT INTO users(id, tenant_id, branch_id, role, name) VALUES ($1,$2,$3,'Bar','Staf disposable QA')`, [actorToReassign, tenant, branchToDelete]);
    await db.query(`INSERT INTO materials(id, tenant_id, branch_id, name, unit) VALUES (919101,$1,$2,'Bahan disposable QA','pck')`, [tenant, branchToDelete]);
    const remove = (tenantId) => one('SELECT delete_branch_cascade_v16($1,$2) AS result', [tenantId, branchToDelete]);
    const before = () => one(`SELECT
      (SELECT branch_id FROM users WHERE id=$1) AS staff_branch,
      (SELECT count(*)::int FROM materials WHERE id IN (910001,910003,919101)) AS material_count,
      (SELECT count(*)::int FROM branches WHERE id=$2) AS branch_count,
      (SELECT count(*)::int FROM audit_logs WHERE action='DELETE_BRANCH' AND target_id=$2::text) AS audits`, [actorToReassign, branchToDelete]);
    const opening = await before();
    const anonymous = await one("SELECT has_function_privilege('anon','public.delete_branch_cascade_v16(uuid,uuid)','EXECUTE') AS allowed");
    assert.equal(anonymous.allowed, false);
    await auth(bar);
    await assert.rejects(remove(tenant), { code: '42501' });
    await auth(owner);
    await assert.rejects(remove(id(222)), { code: '42501' });
    await admin();
    assert.deepEqual(await before(), opening);

    await db.exec(`CREATE FUNCTION reject_fixture_branch_delete() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF OLD.name = 'Cabang disposable QA' THEN RAISE EXCEPTION 'QA rollback branch'; END IF;
      RETURN OLD;
    END; $$;
    CREATE TRIGGER reject_fixture_branch_delete BEFORE DELETE ON branches FOR EACH ROW EXECUTE FUNCTION reject_fixture_branch_delete();`);
    await auth(owner);
    await assert.rejects(remove(tenant), /QA rollback branch/);
    await admin();
    assert.deepEqual(await before(), opening);
    await db.exec('DROP TRIGGER reject_fixture_branch_delete ON branches; DROP FUNCTION reject_fixture_branch_delete();');
    await auth(owner);
    const { result } = await remove(tenant);
    await admin();
    const after = await before();
    assert.equal(result.deleted_branch_id, branchToDelete);
    assert.equal(after.branch_count, 0);
    assert.equal(after.material_count, opening.material_count - 1);
    assert.equal(after.staff_branch, result.reassigned_branch_id);
    assert.equal(after.audits, 1);
    return { status: 'PASS', refusedOtherTenant: true, rollbackRestoredSnapshot: true, auditRows: after.audits };
  });
  await run('TC-ADMIN-086-APPROVAL-SCOPE-AND-RETRY', async () => {
    const servicedTenant = id(223);
    const requestId = id(224);
    await db.query(`INSERT INTO tenants(id,name) VALUES ($1,'Tenant disposable reset QA')`, [servicedTenant]);
    await db.query(`INSERT INTO tenant_reset_requests(id,tenant_id,requested_by,reset_pos,status) VALUES ($1,$2,$3,true,'PENDING')`, [requestId, servicedTenant, owner]);
    await db.query(`INSERT INTO pos_upload_logs(tenant_id,filename) VALUES ($1,'qa-target.xlsx'),($2,'qa-control.xlsx')`, [servicedTenant, tenant]);
    const review = () => one('SELECT approve_tenant_reset($1,true,NULL) AS result', [requestId]);
    const state = () => one(`SELECT
      (SELECT status FROM tenant_reset_requests WHERE id=$1) AS status,
      (SELECT count(*)::int FROM pos_upload_logs WHERE tenant_id=$2) AS target_rows,
      (SELECT count(*)::int FROM pos_upload_logs WHERE tenant_id=$3 AND filename='qa-control.xlsx') AS control_rows,
      (SELECT count(*)::int FROM audit_logs WHERE target_id=$1::text AND action='TENANT_RESET_APPROVED') AS audits`, [requestId, servicedTenant, tenant]);
    await auth(owner);
    await assert.rejects(review(), { code: '42501' });
    await admin();
    assert.deepEqual(await state(), { status: 'PENDING', target_rows: 1, control_rows: 1, audits: 0 });
    await auth(superadmin);
    assert.equal((await review()).result.status, 'COMPLETED');
    await admin();
    assert.deepEqual(await state(), { status: 'COMPLETED', target_rows: 0, control_rows: 1, audits: 1 });
    await db.query(`INSERT INTO pos_upload_logs(tenant_id,filename) VALUES ($1,'qa-after-reset.xlsx')`, [servicedTenant]);
    await auth(superadmin);
    assert.equal((await review()).result.status, 'COMPLETED');
    await admin();
    assert.deepEqual(await state(), { status: 'COMPLETED', target_rows: 1, control_rows: 1, audits: 1 });
    return { status: 'PASS', ownerApprovalDenied: true, otherTenantUnchanged: true, retryPreservedNewRows: true, auditRows: 1 };
  });
  await migration('20261214000002_private_tenant_backup_bucket.sql');
  await run('TC-BACKUP-081-ARCHIVE-STORAGE-SCOPE', async () => {
    const storageKey = `${tenant}/fixture.json`;
    const otherTenant = id(223);
    const otherKey = `${otherTenant}/fixture.json`;
    await db.query(`INSERT INTO storage.objects(id,bucket_id,name) VALUES (gen_random_uuid(),'tenant-backups',$1)`, [otherKey]);
    await db.query(`INSERT INTO backups(tenant_id,filename,storage_path) VALUES ($1,'other.json',$2)`, [otherTenant, otherKey]);
    await db.exec('GRANT DELETE ON storage.objects TO authenticated');
    const insert = (name) => db.query(`INSERT INTO storage.objects(id,bucket_id,name) VALUES (gen_random_uuid(),'tenant-backups',$1)`, [name]);
    const bucket = await one("SELECT public, allowed_mime_types FROM storage.buckets WHERE id='tenant-backups'");
    assert.equal(bucket.public, false);
    assert.deepEqual(bucket.allowed_mime_types, ['application/json']);
    await auth(bar);
    await assert.rejects(insert(storageKey), { code: '42501' });
    await auth(owner);
    await assert.rejects(insert(otherKey), { code: '42501' });
    await insert(storageKey);
    const upload = await one(`INSERT INTO backups(tenant_id,filename,storage_path) VALUES ($1,'fixture.json',$2) RETURNING id`, [tenant, storageKey]);
    assert.ok(upload.id);
    assert.equal(await one('SELECT id FROM backups WHERE tenant_id=$1', [otherTenant]), undefined);
    assert.equal(await one('SELECT name FROM storage.objects WHERE name=$1', [otherKey]), undefined);
    assert.equal((await one('SELECT name FROM storage.objects WHERE name=$1', [storageKey])).name, storageKey);
    await auth(bar);
    assert.equal(await one('SELECT id FROM backups WHERE id=$1', [upload.id]), undefined);
    assert.equal(await one('SELECT name FROM storage.objects WHERE name=$1', [storageKey]), undefined);
    return { status: 'PASS', bucketPrivate: true, ownArchiveVisible: true, otherTenantAndBarDenied: true };
  });
  console.log(JSON.stringify(results,null,2));
  if(Object.values(results).some(x=>x.status==='FAIL'))process.exitCode=1;
} catch(err) {
  console.error(JSON.stringify({message:err.message, sqlstate:err.code, where:err.where, detail:err.detail}));
  process.exitCode=1;
} finally { await db.close(); }
