\set T '''11111111-1111-1111-1111-111111111111'''
\set ON_ERROR_STOP on
CREATE FUNCTION pg_temp.expect(label text, ok boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS NOT TRUE THEN RAISE EXCEPTION 'ASSERT GAGAL: %', label; END IF; RAISE NOTICE 'OK  %', label; END $$;

-- 0) Backfill & data lama tidak berubah
SELECT pg_temp.expect('backfill nama/satuan kiriman lama', (SELECT material_name='QA Susu' AND unit='ml' FROM inter_branch_transfer_items LIMIT 1));
SELECT pg_temp.expect('transaksi lama tetap Rp17', (SELECT amount=17 FROM transactions WHERE id=1));

-- 1) Dispatch langsung oleh Central: Gula(WAC 9), Susu(tanpa WAC -> harga 20), Kopi(WAC 0 -> harga 30)
SET test.uid='a0000000-0000-0000-0000-000000000001';
CREATE TEMP TABLE h AS SELECT * FROM dispatch_branch_shipment_v15('c0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000001',
 '[{"material_id":1,"qty":1},{"material_id":2,"qty":2},{"material_id":3,"qty":1}]'::jsonb,'QA',NULL);
SELECT pg_temp.expect('status DISPATCHED', (SELECT status='DISPATCHED' FROM h));
SELECT pg_temp.expect('OUT Gula = WAC 9 (bukan 17) + snapshot', (SELECT amount=9 AND unit_cost_snapshot=9 AND qty=-1 FROM transactions WHERE material_id=1 AND source_record_id=(SELECT id::text FROM h)));
SELECT pg_temp.expect('OUT Susu fallback harga 20 x2 = 40', (SELECT amount=40 AND unit_cost_snapshot=20 FROM transactions WHERE material_id=2 AND source_record_id=(SELECT id::text FROM h)));
SELECT pg_temp.expect('OUT Kopi (WAC 0) fallback harga 30', (SELECT amount=30 AND unit_cost_snapshot=30 FROM transactions WHERE material_id=3 AND source_record_id=(SELECT id::text FROM h)));
SELECT pg_temp.expect('snapshot item (nama, satuan, unit_cost)', (SELECT count(*)=3 AND bool_and(material_name IS NOT NULL AND unit IS NOT NULL AND unit_cost>0) FROM inter_branch_transfer_items WHERE transfer_id=(SELECT id FROM h)));
SELECT pg_temp.expect('saldo Central berkurang', (SELECT qty_central=9 FROM materials WHERE id=1));
SELECT pg_temp.expect('tepat 1 audit INTER_BRANCH_DISPATCH', (SELECT count(*)=1 FROM audit_logs WHERE action='INTER_BRANCH_DISPATCH' AND target_id=(SELECT id::text FROM h) AND actor_name='Central QA' AND user_id='a0000000-0000-0000-0000-000000000001'));
SELECT pg_temp.expect('audit memuat nomor IBT dan jumlah item', (SELECT (new_data->>'item_count')::int=3 AND new_data->>'transfer_number'=(SELECT transfer_number FROM h) FROM audit_logs WHERE action='INTER_BRANCH_DISPATCH' LIMIT 1));

-- 2) Jalur permintaan + retry idempoten (permintaan BSD untuk QA Gula, material BSD id=4)
INSERT INTO transactions(tenant_id,branch_id,date,material_id,type,location,qty,amount,created_by,notes)
 VALUES (:T,'b0000000-0000-0000-0000-000000000001','2026-12-19',4,'TRANSFER_REQUEST','RESTO',1,0,'a0000000-0000-0000-0000-000000000002','minta');
CREATE TEMP TABLE r1 AS SELECT * FROM dispatch_branch_shipment_v15('c0000000-0000-0000-0000-000000000001',NULL,'[]'::jsonb,NULL,(SELECT max(id) FROM transactions WHERE type='TRANSFER_REQUEST'));
CREATE TEMP TABLE c1 AS SELECT (SELECT count(*) FROM transactions) tx, (SELECT count(*) FROM audit_logs WHERE action='INTER_BRANCH_DISPATCH') au;
CREATE TEMP TABLE r2 AS SELECT * FROM dispatch_branch_shipment_v15('c0000000-0000-0000-0000-000000000001',NULL,'[]'::jsonb,NULL,(SELECT max(id) FROM transactions WHERE type='TRANSFER_REQUEST'));
SELECT pg_temp.expect('retry mengembalikan IBT yang sama', (SELECT r1.id=r2.id FROM r1,r2));
SELECT pg_temp.expect('retry tidak menambah transaksi', (SELECT tx=(SELECT count(*) FROM transactions) FROM c1));
SELECT pg_temp.expect('retry tidak menambah audit', (SELECT au=(SELECT count(*) FROM audit_logs WHERE action='INTER_BRANCH_DISPATCH') FROM c1));
SELECT pg_temp.expect('total audit dispatch = 2 (dua kiriman)', (SELECT count(*)=2 FROM audit_logs WHERE action='INTER_BRANCH_DISPATCH'));

-- 3) Peran lain ditolak
SET test.uid='a0000000-0000-0000-0000-000000000002';
DO $$ BEGIN
  PERFORM dispatch_branch_shipment_v15('b0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000001','[{"material_id":1,"qty":1}]'::jsonb,'x',NULL);
  RAISE EXCEPTION 'seharusnya ditolak';
EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'OK  dispatch oleh Head Bar ditolak'; END $$;

-- 4) Receive oleh Head Bar BSD (kiriman h): Gula 1/1, Susu 1 dari 2 (varians), Kopi 0
INSERT INTO storage.objects(bucket_id,name) VALUES ('branch-receipts',
  (SELECT :T||'/b0000000-0000-0000-0000-000000000001/'||id||'/a0000000-0000-0000-0000-000000000002' FROM h));
CREATE TEMP TABLE items AS SELECT id, material_id FROM inter_branch_transfer_items WHERE transfer_id=(SELECT id FROM h);
CREATE TEMP TABLE rc AS SELECT * FROM receive_branch_shipment_v15((SELECT id FROM h),
 (SELECT jsonb_agg(jsonb_build_object('id',id,'qty_received',CASE material_id WHEN 1 THEN 1 WHEN 2 THEN 1 ELSE 0 END)) FROM items),
 (SELECT :T||'/b0000000-0000-0000-0000-000000000001/'||id||'/a0000000-0000-0000-0000-000000000002' FROM h));
SELECT pg_temp.expect('status VARIANCE_FLAGGED (ada selisih)', (SELECT status='VARIANCE_FLAGGED' AND receiver_name='Ayat' FROM rc));
SELECT pg_temp.expect('IN Gula = Rp9 sama dengan OUT', (SELECT amount=9 AND unit_cost_snapshot=9 FROM transactions WHERE type='IN' AND material_id=4));
SELECT pg_temp.expect('IN Susu 1 x 20 = 20 (material baru di BSD)', (SELECT amount=20 AND unit_cost_snapshot=20 FROM transactions t JOIN materials m ON m.id=t.material_id WHERE t.type='IN' AND m.name='QA Susu' AND m.branch_id='b0000000-0000-0000-0000-000000000001'));
SELECT pg_temp.expect('qty 0 tidak memposting IN (Kopi)', (SELECT count(*)=0 FROM transactions t JOIN materials m ON m.id=t.material_id WHERE t.type='IN' AND m.name='QA Kopi'));
SELECT pg_temp.expect('OUT dan IN seimbang untuk Gula (nilai sama)', (SELECT abs(o.amount)=n.amount AND o.unit_cost_snapshot=n.unit_cost_snapshot FROM transactions o, transactions n WHERE o.material_id=1 AND o.source_record_id=(SELECT id::text FROM h) AND n.type='IN' AND n.material_id=4 AND n.source_record_id=(SELECT id::text FROM items WHERE material_id=1)));
SELECT pg_temp.expect('tepat 1 audit INTER_BRANCH_RECEIVE', (SELECT count(*)=1 AND bool_and((new_data->>'has_variance')::boolean) AND bool_and(new_data->>'status'='VARIANCE_FLAGGED') FROM audit_logs WHERE action='INTER_BRANCH_RECEIVE' AND target_id=(SELECT id::text FROM h)));
CREATE TEMP TABLE c2 AS SELECT (SELECT count(*) FROM transactions) tx, (SELECT count(*) FROM audit_logs WHERE action='INTER_BRANCH_RECEIVE') au;
CREATE TEMP TABLE rc2 AS SELECT * FROM receive_branch_shipment_v15((SELECT id FROM h),'[]'::jsonb,'bebas');
SELECT pg_temp.expect('receive ulang kembali tanpa efek (transaksi)', (SELECT tx=(SELECT count(*) FROM transactions) FROM c2));
SELECT pg_temp.expect('receive ulang kembali tanpa efek (audit)', (SELECT au=(SELECT count(*) FROM audit_logs WHERE action='INTER_BRANCH_RECEIVE') FROM c2));

-- 5) Laporan Owner: OUT mutasi tidak dihitung sebagai pengeluaran
RESET test.uid;
INSERT INTO transactions(tenant_id,branch_id,date,material_id,type,location,qty,amount,source_module) VALUES
 (:T,'b0000000-0000-0000-0000-000000000001','2026-12-19',4,'OUT','RESTO',-1,100,'daily_inventory'),
 (:T,'b0000000-0000-0000-0000-000000000002','2026-12-19',4,'PURCHASE_IN','RESTO',1,44,'po'),
 (:T,'c0000000-0000-0000-0000-000000000001','2026-12-19',1,'PURCHASE_IN','CENTRAL',2,18,'po'),
 (:T,'b0000000-0000-0000-0000-000000000001','2026-12-19',4,'WASTE','RESTO',-1,3,'waste'),
 (:T,'b0000000-0000-0000-0000-000000000001','2026-12-19',4,'POS_SALE','RESTO',0,500,'pos');
SELECT pg_temp.expect('Owner: pengeluaran = 100 (BSD OUT) + 44 (Kasuna belanja) + 18 (Central belanja), tanpa OUT mutasi',
  (SELECT actual_expense=162 AND waste_loss=3 AND revenue=500 FROM get_owner_dashboard_finance_v19('2026-12-01','2026-12-31')));
SELECT pg_temp.expect('Owner: OUT mutasi memang ada di ledger periode itu (bukti filter bekerja)',
  (SELECT sum(abs(amount))>0 FROM transactions WHERE source_module='inter_branch_dispatch' AND date>='2026-12-01'));
SELECT pg_temp.expect('Owner: hak akses authenticated, bukan anon', has_function_privilege('authenticated','get_owner_dashboard_finance_v19(date,date)','EXECUTE') AND NOT has_function_privilege('anon','get_owner_dashboard_finance_v19(date,date)','EXECUTE'));
