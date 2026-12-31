\set ON_ERROR_STOP on
\set T '''11111111-1111-1111-1111-111111111111'''
-- UUID pengguna: 01 Owner, 02 Head Bar, 03 Bar, 04 Owner tenant lain, 09 Superadmin.
-- Setiap pernyataan dijalankan lewat testh.run_as(peran, uid, sql) dan hasilnya diperiksa sebagai postgres.

-- 0) Pelindung terpasang
SELECT testh.expect('trigger pelindung terpasang dan aktif BEFORE UPDATE',
  (SELECT count(*)=1 FROM pg_trigger WHERE tgrelid='public.tenants'::regclass AND tgname='bv2_guard_tenant_entitlement_trg'
     AND tgenabled='O' AND (tgtype & 2)=2 AND (tgtype & 16)=16));

-- 1) Owner: kolom biasa tetap bisa ditulis (jalur updateTenantSettings dan TenantAdminPanel)
SELECT testh.expect('Owner ubah company_name', testh.run_as('authenticated','a0000000-0000-0000-0000-000000000001', format('UPDATE public.tenants SET company_name=%L WHERE id=%L','Umatis Baru',:T))='OK:1');
SELECT testh.expect('Owner ubah pos_tax_rate dan pos_service_charge', testh.run_as('authenticated','a0000000-0000-0000-0000-000000000001', format('UPDATE public.tenants SET pos_tax_rate=11, pos_service_charge=5 WHERE id=%L',:T))='OK:1');
SELECT testh.expect('Owner ubah overhead_pct dan locked_until', testh.run_as('authenticated','a0000000-0000-0000-0000-000000000001', format('UPDATE public.tenants SET overhead_pct=0.1, locked_until_month=11, locked_until_year=2026 WHERE id=%L',:T))='OK:1');
SELECT testh.expect('Owner ubah is_pos_enabled', testh.run_as('authenticated','a0000000-0000-0000-0000-000000000001', format('UPDATE public.tenants SET is_pos_enabled=true WHERE id=%L',:T))='OK:1');
SELECT testh.expect('nilai kolom biasa tersimpan', (SELECT company_name='Umatis Baru' AND pos_tax_rate=11 AND pos_service_charge=5 AND is_pos_enabled AND locked_until_month=11 FROM public.tenants WHERE id=:T));

-- 2) Owner: kolom entitlement ditolak (masing-masing 42501)
SELECT testh.expect('Owner ubah plan_type ditolak', testh.run_as('authenticated','a0000000-0000-0000-0000-000000000001', format('UPDATE public.tenants SET plan_type=%L WHERE id=%L','PRO',:T))='ERR:42501');
SELECT testh.expect('Owner ubah pos_daily_limit ditolak', testh.run_as('authenticated','a0000000-0000-0000-0000-000000000001', format('UPDATE public.tenants SET pos_daily_limit=100000 WHERE id=%L',:T))='ERR:42501');
SELECT testh.expect('Owner ubah recipe_limit ditolak', testh.run_as('authenticated','a0000000-0000-0000-0000-000000000001', format('UPDATE public.tenants SET recipe_limit=100000 WHERE id=%L',:T))='ERR:42501');
SELECT testh.expect('Owner ubah status ditolak', testh.run_as('authenticated','a0000000-0000-0000-0000-000000000001', format('UPDATE public.tenants SET status=%L WHERE id=%L','SUSPENDED',:T))='ERR:42501');
-- Dua langkah: pembacaan keadaan harus di pernyataan terpisah agar tidak memakai snapshot sebelum UPDATE.
CREATE TEMP TABLE mixed AS SELECT testh.run_as('authenticated','a0000000-0000-0000-0000-000000000001', format('UPDATE public.tenants SET company_name=%L, plan_type=%L WHERE id=%L','Dibajak','PRO',:T)) AS r;
SELECT testh.expect('pernyataan campuran ditolak 42501', (SELECT r FROM mixed)='ERR:42501');
SELECT testh.expect('pernyataan campuran tidak mengubah apa pun (company_name dan plan_type tetap)', (SELECT company_name='Umatis Baru' AND plan_type='LANGKAH_AWAL' FROM public.tenants WHERE id=:T));

-- 3) Nilai sama tidak ditolak (klien yang mengirim seluruh baris)
SELECT testh.expect('menulis plan_type=plan_type tidak ditolak', testh.run_as('authenticated','a0000000-0000-0000-0000-000000000001', format('UPDATE public.tenants SET plan_type=plan_type WHERE id=%L',:T))='OK:1');
SELECT testh.expect('menulis seluruh kolom entitlement dengan nilai lama tidak ditolak', testh.run_as('authenticated','a0000000-0000-0000-0000-000000000001',
  format('UPDATE public.tenants SET plan_type=%L, pos_daily_limit=50, recipe_limit=50, status=%L, company_name=%L WHERE id=%L','LANGKAH_AWAL','ACTIVE','Umatis Lagi',:T))='OK:1');

-- 4) Head Bar: sama seperti Owner (bv60 mengizinkan head bar, trigger harus menahan kolom entitlement)
SELECT testh.expect('Head Bar ubah pos_tax_rate berhasil', testh.run_as('authenticated','a0000000-0000-0000-0000-000000000002', format('UPDATE public.tenants SET pos_tax_rate=10 WHERE id=%L',:T))='OK:1');
SELECT testh.expect('Head Bar ubah plan_type ditolak', testh.run_as('authenticated','a0000000-0000-0000-0000-000000000002', format('UPDATE public.tenants SET plan_type=%L WHERE id=%L','PRO',:T))='ERR:42501');
SELECT testh.expect('Head Bar ubah pos_daily_limit ditolak', testh.run_as('authenticated','a0000000-0000-0000-0000-000000000002', format('UPDATE public.tenants SET pos_daily_limit=999999 WHERE id=%L',:T))='ERR:42501');

-- 5) Bar biasa dan tenant lain: RLS menahan (0 baris, tanpa galat), nilai tidak berubah
SELECT testh.expect('Bar biasa tidak bisa mengubah baris (0 baris)', testh.run_as('authenticated','a0000000-0000-0000-0000-000000000003', format('UPDATE public.tenants SET pos_tax_rate=99 WHERE id=%L',:T))='OK:0');
SELECT testh.expect('Owner tenant lain tidak bisa mengubah baris ini (0 baris)', testh.run_as('authenticated','a0000000-0000-0000-0000-000000000004', format('UPDATE public.tenants SET company_name=%L WHERE id=%L','x',:T))='OK:0');
SELECT testh.expect('anon tidak bisa mengubah baris (0 baris)', testh.run_as('anon',NULL, format('UPDATE public.tenants SET company_name=%L WHERE id=%L','x',:T))='OK:0');
SELECT testh.expect('nilai tidak berubah oleh Bar, tenant lain, anon', (SELECT pos_tax_rate=10 AND company_name='Umatis Lagi' FROM public.tenants WHERE id=:T));

-- 6) Jalur sah tetap jalan
SELECT testh.expect('Superadmin ubah plan_type', testh.run_as('authenticated','a0000000-0000-0000-0000-000000000009', format('UPDATE public.tenants SET plan_type=%L WHERE id=%L','PRO',:T))='OK:1');
SELECT testh.expect('Superadmin ubah pos_daily_limit, recipe_limit, status sekaligus', testh.run_as('authenticated','a0000000-0000-0000-0000-000000000009', format('UPDATE public.tenants SET pos_daily_limit=500, recipe_limit=300, status=%L WHERE id=%L','ACTIVE',:T))='OK:1');
SELECT testh.expect('nilai dari Superadmin tersimpan', (SELECT plan_type='PRO' AND pos_daily_limit=500 AND recipe_limit=300 FROM public.tenants WHERE id=:T));
SELECT testh.expect('service_role ubah plan_type', testh.run_as('service_role',NULL, format('UPDATE public.tenants SET plan_type=%L WHERE id=%L','LANGKAH_AWAL',:T))='OK:1');
CREATE TEMP TABLE definer AS SELECT testh.run_as('authenticated','a0000000-0000-0000-0000-000000000001', format('SELECT testh.definer_set_status(%L,%L)',:T,'ARCHIVED')) AS r;
SELECT testh.expect('fungsi SECURITY DEFINER (pemilik postgres) dipanggil Owner tidak ditolak', (SELECT r FROM definer)='OK:1');
SELECT testh.expect('fungsi SECURITY DEFINER benar-benar mengubah status', (SELECT status='ARCHIVED' FROM public.tenants WHERE id=:T));
SELECT testh.expect('postgres (migrasi atau konsol) ubah plan_type langsung', testh.run_as('postgres',NULL, format('UPDATE public.tenants SET plan_type=%L, status=%L WHERE id=%L','PRO','ACTIVE',:T))='OK:1');
SELECT testh.expect('Superadmin membuat tenant baru (INSERT tidak terpengaruh)', testh.run_as('authenticated','a0000000-0000-0000-0000-000000000009', format('INSERT INTO public.tenants(id,name,company_name,plan_type) VALUES (%L,%L,%L,%L)','33333333-3333-3333-3333-333333333333','Baru','Baru','PRO'))='OK:1');
SELECT testh.expect('tenant lain tidak ikut berubah', (SELECT plan_type='LANGKAH_AWAL' AND pos_daily_limit=50 FROM public.tenants WHERE id='22222222-2222-2222-2222-222222222222'));
