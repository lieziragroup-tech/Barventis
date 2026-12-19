\set T '''11111111-1111-1111-1111-111111111111'''
INSERT INTO branches(id,tenant_id,name,is_central) VALUES
 ('c0000000-0000-0000-0000-000000000001',:T,'Central',true),
 ('b0000000-0000-0000-0000-000000000001',:T,'BSD',false),
 ('b0000000-0000-0000-0000-000000000002',:T,'Kasuna',false);
INSERT INTO users(id,tenant_id,branch_id,name,role) VALUES
 ('a0000000-0000-0000-0000-000000000001',:T,'c0000000-0000-0000-0000-000000000001','Central QA','central'),
 ('a0000000-0000-0000-0000-000000000002',:T,'b0000000-0000-0000-0000-000000000001','Ayat','head_bar');
-- Central: Gula (harga terakhir 17, WAC 9), Susu (harga 20, tanpa WAC), Kopi (WAC 0 -> fallback harga 30)
INSERT INTO materials(tenant_id,branch_id,name,category,unit,full_pack,price,new_price,supplier,item_code,qty_central) VALUES
 (:T,'c0000000-0000-0000-0000-000000000001','QA Gula','Umum','gram','1 pck',17,17,'-','G1',10),
 (:T,'c0000000-0000-0000-0000-000000000001','QA Susu','Umum','ml','1 pck',20,NULL,'-','S1',10),
 (:T,'c0000000-0000-0000-0000-000000000001','QA Kopi','Umum','gram','1 pck',30,30,'-','K1',10);
INSERT INTO materials(tenant_id,branch_id,name,category,unit,full_pack,price,new_price,supplier,item_code,qty_resto) VALUES
 (:T,'b0000000-0000-0000-0000-000000000001','QA Gula','Umum','gram','1 pck',17,17,'-','G1',0);
INSERT INTO material_location_costs(tenant_id,material_id,location,average_unit_cost,source) VALUES
 (:T,1,'CENTRAL',9,'PURCHASE_WAC'),(:T,3,'CENTRAL',0,'PURCHASE_WAC');
-- Kiriman LAMA (sebelum migrasi): item tanpa snapshot, status RECEIVED.
INSERT INTO inter_branch_transfers(id,tenant_id,transfer_number,from_branch_id,to_branch_id,status)
 VALUES ('f0000000-0000-0000-0000-00000000000a',:T,'IBT-LAMA','c0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000001','RECEIVED');
INSERT INTO inter_branch_transfer_items(tenant_id,transfer_id,material_id,qty_dispatched,qty_received)
 VALUES (:T,'f0000000-0000-0000-0000-00000000000a',2,1,1);
-- Transaksi lama bernilai harga terakhir (tidak boleh berubah oleh migrasi).
INSERT INTO transactions(tenant_id,branch_id,date,material_id,type,location,qty,amount,source_module,source_record_id)
 VALUES (:T,'c0000000-0000-0000-0000-000000000001','2026-12-10',1,'OUT','CENTRAL',-1,17,'inter_branch_dispatch','f0000000-0000-0000-0000-00000000000a');
