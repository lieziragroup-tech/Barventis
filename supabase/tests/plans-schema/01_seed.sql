-- Data awal SEBELUM migrasi (supaya backfill diuji pada tenant yang sudah ada).
-- Waktu penting: batas hari WIB dihitung dari sekarang; order sengaja diletakkan di sekitar batas tengah malam WIB.
INSERT INTO public.tenants(id, name, company_name, status, plan_type) VALUES
  ('aaaaaaaa-0000-0000-0000-000000000001','t1','Tenant Satu','active','LANGKAH_AWAL'),
  ('aaaaaaaa-0000-0000-0000-000000000002','t2','Tenant Dua','active','TUMBUH_BERSAMA'),
  ('aaaaaaaa-0000-0000-0000-000000000003','t3','Tenant Tiga','suspended','LANGKAH_AWAL'),
  ('aaaaaaaa-0000-0000-0000-000000000004','t4','Tenant Empat','ACTIVE','PRO');

INSERT INTO public.users(id, tenant_id, role, is_active) VALUES
  ('bbbbbbbb-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','Admin / Owner',true),
  ('bbbbbbbb-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-000000000001','Bar',true),
  ('bbbbbbbb-0000-0000-0000-000000000003','aaaaaaaa-0000-0000-0000-000000000001','Bar',true),      -- Head Bar nyata: role Bar (sub_role tidak dimodelkan)
  ('bbbbbbbb-0000-0000-0000-000000000004','aaaaaaaa-0000-0000-0000-000000000001','Purchasing',true),
  ('bbbbbbbb-0000-0000-0000-000000000005','aaaaaaaa-0000-0000-0000-000000000001','Bar',false),     -- nonaktif: tidak dihitung
  ('bbbbbbbb-0000-0000-0000-000000000011','aaaaaaaa-0000-0000-0000-000000000002','Owner',true),
  ('bbbbbbbb-0000-0000-0000-000000000099',NULL,'Super Admin',true);

INSERT INTO public.branches(id, tenant_id, code, name, is_central, is_active) VALUES
  ('cccccccc-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','BSD','BSD',false,true),
  ('cccccccc-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-000000000001','CEN','Central',true,true),
  ('cccccccc-0000-0000-0000-000000000003','aaaaaaaa-0000-0000-0000-000000000001','OLD','Lama',false,false),
  ('cccccccc-0000-0000-0000-000000000011','aaaaaaaa-0000-0000-0000-000000000002','BSD','BSD',false,true);

-- Bahan: satu bahan disimpan per cabang (OBSERVED pada data live). Aktif unik T1 = gula, kopi (2).
INSERT INTO public.materials(tenant_id, branch_id, name, is_active) VALUES
  ('aaaaaaaa-0000-0000-0000-000000000001','cccccccc-0000-0000-0000-000000000001','Gula',true),
  ('aaaaaaaa-0000-0000-0000-000000000001','cccccccc-0000-0000-0000-000000000001','Kopi',true),
  ('aaaaaaaa-0000-0000-0000-000000000001','cccccccc-0000-0000-0000-000000000001','Teh',false),
  ('aaaaaaaa-0000-0000-0000-000000000001','cccccccc-0000-0000-0000-000000000002',' gula ',true),
  ('aaaaaaaa-0000-0000-0000-000000000001','cccccccc-0000-0000-0000-000000000002','KOPI',true),
  ('aaaaaaaa-0000-0000-0000-000000000002','cccccccc-0000-0000-0000-000000000011','Susu',true);

-- Resep aktif unik T1 = latte, mocha (2); 'Old' sudah dihapus lunak.
INSERT INTO public.recipes(tenant_id, menu_name, deleted_at) VALUES
  ('aaaaaaaa-0000-0000-0000-000000000001','Latte',NULL),
  ('aaaaaaaa-0000-0000-0000-000000000001','latte ',NULL),
  ('aaaaaaaa-0000-0000-0000-000000000001','Mocha',NULL),
  ('aaaaaaaa-0000-0000-0000-000000000001','Old',now());

-- Order kasir T1: dua pada hari WIB ini (tepat awal hari dan 23:59:59), satu satu detik sebelum awal hari (kemarin).
INSERT INTO public.pos_orders(tenant_id, created_at)
SELECT 'aaaaaaaa-0000-0000-0000-000000000001'::uuid, x FROM (VALUES
  (((now() AT TIME ZONE 'Asia/Jakarta')::date)::timestamp AT TIME ZONE 'Asia/Jakarta'),
  (((now() AT TIME ZONE 'Asia/Jakarta')::date)::timestamp AT TIME ZONE 'Asia/Jakarta' + interval '23 hours 59 minutes 59 seconds'),
  (((now() AT TIME ZONE 'Asia/Jakarta')::date)::timestamp AT TIME ZONE 'Asia/Jakarta' - interval '1 second')
) v(x);
