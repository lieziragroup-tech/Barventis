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
    CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean);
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
  console.log(JSON.stringify(results,null,2));
  if(Object.values(results).some(x=>x.status==='FAIL'))process.exitCode=1;
} catch(err) {
  console.error(JSON.stringify({message:err.message, sqlstate:err.code, where:err.where, detail:err.detail}));
  process.exitCode=1;
} finally { await db.close(); }
