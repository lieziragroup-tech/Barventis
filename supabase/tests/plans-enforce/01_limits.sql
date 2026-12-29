-- TP-3 skenario 01: batas numerik per sumber (CX-PLAN-03..07, 14, 19). Setiap blok memakai tenant sendiri.
-- Data awal selalu dibuat dengan saklar MATI (sama dengan kondisi hosted sebelum penegakan), lalu saklar dinyalakan untuk asersi.

-- A. Saklar: mati = tidak ada penolakan sama sekali; hidup = penolakan kembali; tenant di atas batas tidak diubah datanya.
DO $t$
DECLARE u uuid; x text; before_cnt bigint;
BEGIN
  PERFORM testh.saklar(false);
  u := testh.mk('UMKM');
  x := testh.try(format($f$SELECT testh.branches(%L, 3)$f$, u)) || '/' || testh.try(format($f$SELECT testh.users_n(%L, 5)$f$, u));
  PERFORM testh.expect('A1 saklar mati: UMKM menampung 3 cabang dan 5 akun tanpa penolakan (' || x || ')', x = 'OK/OK' AND testh.cnt('branches', u) = 3 AND testh.cnt('users', u) = 5);
  x := testh.try(format($f$INSERT INTO public.branches (tenant_id, code, name) VALUES (%L, 'EXTRA', 'Ekstra')$f$, u));
  PERFORM testh.expect('A2 saklar mati: cabang ke-4 tetap lolos (' || x || ')', x = 'OK');

  PERFORM testh.saklar(true);
  before_cnt := testh.cnt('branches', u);
  x := testh.try(format($f$INSERT INTO public.branches (tenant_id, code, name) VALUES (%L, 'EXTRA2', 'Ekstra 2')$f$, u));
  PERFORM testh.expect('A3 saklar hidup: tenant di atas batas ditolak menambah (' || x || ')', x = 'ERR:53400:PLAN_LIMIT|branches|1|4');
  PERFORM testh.expect('A4 penolakan tidak mengubah data', testh.cnt('branches', u) = before_cnt);
  PERFORM testh.saklar(false);
  x := testh.try(format($f$INSERT INTO public.branches (tenant_id, code, name) VALUES (%L, 'EXTRA3', 'Ekstra 3')$f$, u));
  PERFORM testh.expect('A5 saklar dimatikan lagi: lolos kembali (' || x || ')', x = 'OK');
END $t$;

-- B. Cabang: tepat di batas lolos, satu di atasnya ditolak; tidak aktif tidak dihitung; reaktivasi dan nonaktifkan.
DO $t$
DECLARE u uuid; r uuid; x text; b_inactive uuid; b_active uuid;
BEGIN
  PERFORM testh.saklar(true);
  u := testh.mk('UMKM');
  x := testh.try(format($f$INSERT INTO public.branches (tenant_id, code, name) VALUES (%L, 'C1', 'Satu')$f$, u));
  PERFORM testh.expect('B1 UMKM cabang ke-1 lolos (' || x || ')', x = 'OK');
  x := testh.try(format($f$INSERT INTO public.branches (tenant_id, code, name) VALUES (%L, 'C2', 'Dua')$f$, u));
  PERFORM testh.expect('B2 UMKM cabang ke-2 ditolak persis (' || x || ')', x = 'ERR:53400:PLAN_LIMIT|branches|1|1');
  PERFORM testh.expect('B3 baris ditolak tidak tertulis', testh.cnt('branches', u) = 1);
  x := testh.try(format($f$INSERT INTO public.branches (tenant_id, code, name, is_active) VALUES (%L, 'C3', 'Lama', false)$f$, u));
  PERFORM testh.expect('B4 cabang tidak aktif tidak dihitung walau di batas (' || x || ')', x = 'OK');
  SELECT id INTO b_inactive FROM public.branches WHERE tenant_id = u AND NOT is_active;
  SELECT id INTO b_active FROM public.branches WHERE tenant_id = u AND is_active;
  x := testh.try(format($f$UPDATE public.branches SET is_active = true WHERE id = %L$f$, b_inactive));
  PERFORM testh.expect('B5 reaktivasi pada batas ditolak (' || x || ')', x = 'ERR:53400:PLAN_LIMIT|branches|1|1');
  x := testh.try(format($f$UPDATE public.branches SET name = 'Ganti', is_active = true WHERE id = %L$f$, b_active));
  PERFORM testh.expect('B6 mengedit baris yang sudah aktif (is_active true ke true) tidak ditolak (' || x || ')', x = 'OK');
  x := testh.try(format($f$UPDATE public.branches SET is_active = false WHERE id = %L$f$, b_active));
  PERFORM testh.expect('B7 menonaktifkan membebaskan slot (' || x || ')', x = 'OK');
  x := testh.try(format($f$UPDATE public.branches SET is_active = true WHERE id = %L$f$, b_inactive));
  PERFORM testh.expect('B8 reaktivasi setelah slot bebas lolos (' || x || ')', x = 'OK');

  r := testh.mk('RESTO');
  FOR i IN 1..3 LOOP
    x := testh.try(format($f$INSERT INTO public.branches (tenant_id, code, name) VALUES (%L, 'R%s', 'R')$f$, r, i));
    PERFORM testh.expect('B9.' || i || ' RESTO cabang ke-' || i || ' lolos (' || x || ')', x = 'OK');
  END LOOP;
  x := testh.try(format($f$INSERT INTO public.branches (tenant_id, code, name) VALUES (%L, 'R4', 'R')$f$, r));
  PERFORM testh.expect('B10 RESTO cabang ke-4 ditolak (' || x || ')', x = 'ERR:53400:PLAN_LIMIT|branches|3|3');
END $t$;

-- C. Akun aktif, termasuk jalur redeem undangan (pernyataan INSERT ... ON CONFLICT yang disalin dari fungsi live).
DO $t$
DECLARE u uuid; x text; existing uuid; inactive_id uuid; n bigint; new_id uuid := gen_random_uuid();
BEGIN
  PERFORM testh.saklar(false);
  u := testh.mk('UMKM');
  PERFORM testh.users_n(u, 2);
  PERFORM testh.users_n(u, 1, false);
  SELECT id INTO existing FROM public.users WHERE tenant_id = u AND is_active LIMIT 1;
  SELECT id INTO inactive_id FROM public.users WHERE tenant_id = u AND NOT is_active;
  PERFORM testh.saklar(true);
  x := testh.try(format($f$INSERT INTO public.users (id, tenant_id, role) VALUES (gen_random_uuid(), %L, 'Bar')$f$, u));
  PERFORM testh.expect('C1 akun aktif ke-3 pada UMKM lolos (' || x || ')', x = 'OK');
  x := testh.try(format($f$INSERT INTO public.users (id, tenant_id, role) VALUES (gen_random_uuid(), %L, 'Bar')$f$, u));
  PERFORM testh.expect('C2 akun aktif ke-4 ditolak (' || x || ')', x = 'ERR:53400:PLAN_LIMIT|users|3|3');
  x := testh.try(format($f$INSERT INTO public.users (id, tenant_id, role, is_active) VALUES (gen_random_uuid(), %L, 'Bar', false)$f$, u));
  PERFORM testh.expect('C3 akun tidak aktif tidak dihitung (' || x || ')', x = 'OK');
  x := testh.try(format($f$UPDATE public.users SET is_active = true WHERE id = %L$f$, inactive_id));
  PERFORM testh.expect('C4 reaktivasi akun pada batas ditolak (' || x || ')', x = 'ERR:53400:PLAN_LIMIT|users|3|3');
  x := testh.try($f$INSERT INTO public.users (id, tenant_id, role) VALUES (gen_random_uuid(), NULL, 'Super Admin')$f$);
  PERFORM testh.expect('C5 akun tanpa tenant (Super Admin) dilewati (' || x || ')', x = 'OK');

  -- Redeem undangan nyata: akun baru pada tenant penuh ditolak; baris profil yang sudah ada (ON CONFLICT) tidak dihitung sebagai akun baru.
  x := testh.try(format($f$INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES (%L, 'baru@uji.test', jsonb_build_object('tenant_id', %L))$f$, new_id, u));
  PERFORM testh.expect('C6 redeem akun baru pada tenant penuh ditolak (' || x || ')', x = 'ERR:53400:PLAN_LIMIT|users|3|3');
  PERFORM testh.expect('C7 redeem yang ditolak tidak meninggalkan akun', NOT EXISTS (SELECT 1 FROM public.users WHERE id = new_id) AND NOT EXISTS (SELECT 1 FROM auth.users WHERE id = new_id));
  n := testh.cnt('users', u);
  x := testh.try(format($f$INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES (%L, 'ada@uji.test', jsonb_build_object('tenant_id', %L))$f$, existing, u));
  PERFORM testh.expect('C8 redeem untuk profil aktif yang sudah ada pada tenant penuh lolos tanpa akun baru (' || x || ')', x = 'OK' AND testh.cnt('users', u) = n);
  x := testh.try(format($f$INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES (%L, 'mati@uji.test', jsonb_build_object('tenant_id', %L))$f$, inactive_id, u));
  PERFORM testh.expect('C9 redeem untuk profil nonaktif tidak mengaktifkannya (' || left(x, 9) || ')', x LIKE 'ERR:42501:%');
  PERFORM testh.expect('C10 profil nonaktif tetap nonaktif', NOT (SELECT is_active FROM public.users WHERE id = inactive_id));
  PERFORM testh.saklar(false);
END $t$;

-- D. Resep: nama unik (huruf besar dan spasi tepi dianggap sama), hapus lunak, pemulihan.
DO $t$
DECLARE u uuid; x text; sample_id uuid;
BEGIN
  PERFORM testh.saklar(false);
  u := testh.mk('UMKM');
  PERFORM testh.recipes_n(u, 98);
  INSERT INTO public.recipes (tenant_id, menu_name) VALUES (u, 'Latte'), (u, '  LATTE ');
  PERFORM testh.expect('D0 awal: 100 nama unik pada 100 baris + 1 kembaran', (SELECT count(DISTINCT lower(btrim(menu_name))) FROM public.recipes WHERE tenant_id = u) = 99 AND testh.cnt('recipes', u) = 100);
  INSERT INTO public.recipes (tenant_id, menu_name) VALUES (u, 'Mocha');
  PERFORM testh.saklar(true);
  PERFORM testh.expect('D1 pemakaian = 100 nama unik', public.bv2_plan_usage(u, 'recipes') = 100);
  x := testh.try(format($f$INSERT INTO public.recipes (tenant_id, menu_name) VALUES (%L, 'Menu Baru')$f$, u));
  PERFORM testh.expect('D2 menu unik ke-101 ditolak (' || x || ')', x = 'ERR:53400:PLAN_LIMIT|recipes|100|100');
  x := testh.try(format($f$INSERT INTO public.recipes (tenant_id, menu_name) VALUES (%L, ' mOcHa  ')$f$, u));
  PERFORM testh.expect('D3 nama kembar beda huruf dan spasi tidak menambah hitungan (' || x || ')', x = 'OK');
  x := testh.try(format($f$INSERT INTO public.recipes (tenant_id, menu_name, deleted_at) VALUES (%L, 'Sudah Dihapus', now())$f$, u));
  PERFORM testh.expect('D4 baris yang sudah dihapus lunak tidak dihitung (' || x || ')', x = 'OK');
  SELECT id INTO sample_id FROM public.recipes WHERE tenant_id = u AND menu_name = 'Menu 1';
  x := testh.try(format($f$UPDATE public.recipes SET deleted_at = now() WHERE id = %L$f$, sample_id));
  PERFORM testh.expect('D5 hapus lunak lolos (' || x || ')', x = 'OK' AND public.bv2_plan_usage(u, 'recipes') = 99);
  x := testh.try(format($f$INSERT INTO public.recipes (tenant_id, menu_name) VALUES (%L, 'Menu Baru')$f$, u));
  PERFORM testh.expect('D6 slot yang dibebaskan terpakai menu baru (' || x || ')', x = 'OK');
  x := testh.try(format($f$UPDATE public.recipes SET deleted_at = NULL WHERE id = %L$f$, sample_id));
  PERFORM testh.expect('D7 pemulihan pada batas ditolak (' || x || ')', x = 'ERR:53400:PLAN_LIMIT|recipes|100|100');
  x := testh.try(format($f$INSERT INTO public.recipes (tenant_id, menu_name) VALUES (%L, 'sudah dihapus')$f$, u));
  PERFORM testh.expect('D8 nama yang hanya ada pada baris terhapus lunak tetap menambah hitungan: ditolak (' || x || ')', x = 'ERR:53400:PLAN_LIMIT|recipes|100|100');
  PERFORM testh.saklar(false);
END $t$;

-- E. Bahan: nama unik lintas cabang (PL-10), reaktivasi pada batas (CX-PLAN-06, 07).
DO $t$
DECLARE u uuid; b1 uuid; b2 uuid; x text; id300 uuid; id301 uuid;
BEGIN
  PERFORM testh.saklar(false);
  u := testh.mk('UMKM');
  b1 := gen_random_uuid(); b2 := gen_random_uuid();
  PERFORM testh.materials_n(u, b1, 300);
  PERFORM testh.materials_n(u, b2, 150);
  PERFORM testh.saklar(true);
  PERFORM testh.expect('E1 450 baris cabang = 300 nama unik', testh.cnt('materials', u) = 450 AND public.bv2_plan_usage(u, 'materials') = 300);
  x := testh.try(format($f$INSERT INTO public.materials (tenant_id, branch_id, name) VALUES (%L, %L, 'Bahan Baru')$f$, u, b1));
  PERFORM testh.expect('E2 nama unik ke-301 ditolak (' || x || ')', x = 'ERR:53400:PLAN_LIMIT|materials|300|300');
  x := testh.try(format($f$INSERT INTO public.materials (tenant_id, branch_id, name) VALUES (%L, %L, ' BAHAN 151 ')$f$, u, b2));
  PERFORM testh.expect('E3 baris cabang kedua untuk nama yang sudah aktif lolos (' || x || ')', x = 'OK');
  PERFORM testh.expect('E4 hitungan tetap 300', public.bv2_plan_usage(u, 'materials') = 300);
  x := testh.try(format($f$INSERT INTO public.materials (tenant_id, branch_id, name, is_active) VALUES (%L, %L, 'Bahan Mati', false)$f$, u, b1));
  PERFORM testh.expect('E5 bahan tidak aktif tidak dihitung (' || x || ')', x = 'OK');

  -- Menonaktifkan satu baris cabang dari nama yang masih aktif di cabang lain tidak membebaskan slot.
  x := testh.try(format($f$UPDATE public.materials SET is_active = false WHERE tenant_id = %L AND branch_id = %L AND name = 'Bahan 1'$f$, u, b1));
  PERFORM testh.expect('E6 nonaktifkan baris cabang 1 dari nama yang masih aktif di cabang 2: hitungan tetap 300 (' || x || ')', x = 'OK' AND public.bv2_plan_usage(u, 'materials') = 300);
  x := testh.try(format($f$UPDATE public.materials SET is_active = true WHERE tenant_id = %L AND branch_id = %L AND name = 'Bahan 1'$f$, u, b1));
  PERFORM testh.expect('E7 aktifkan kembali baris itu lolos karena namanya sudah dihitung (' || x || ')', x = 'OK');

  SELECT id INTO id300 FROM public.materials WHERE tenant_id = u AND branch_id = b1 AND name = 'Bahan 300';
  x := testh.try(format($f$UPDATE public.materials SET is_active = false WHERE id = %L$f$, id300));
  PERFORM testh.expect('E8 nonaktifkan nama yang hanya ada di satu cabang membebaskan slot (' || x || ')', x = 'OK' AND public.bv2_plan_usage(u, 'materials') = 299);
  x := testh.try(format($f$INSERT INTO public.materials (tenant_id, branch_id, name) VALUES (%L, %L, 'Bahan 301')$f$, u, b1));
  PERFORM testh.expect('E9 nama baru mengisi slot itu (' || x || ')', x = 'OK');
  x := testh.try(format($f$UPDATE public.materials SET is_active = true WHERE id = %L$f$, id300));
  PERFORM testh.expect('E10 reaktivasi pada batas ditolak (' || x || ')', x = 'ERR:53400:PLAN_LIMIT|materials|300|300');
  SELECT id INTO id301 FROM public.materials WHERE tenant_id = u AND branch_id = b1 AND name = 'Bahan 301';
  x := testh.try(format($f$UPDATE public.materials SET is_active = false WHERE id = %L$f$, id301));
  x := x || '/' || testh.try(format($f$UPDATE public.materials SET is_active = true WHERE id = %L$f$, id300));
  PERFORM testh.expect('E11 setelah satu dilepas, reaktivasi lolos (' || x || ')', x = 'OK/OK');
  x := testh.try(format($f$INSERT INTO public.materials (tenant_id, branch_id, name, is_active) VALUES (%L, %L, 'Bahan Tidur', false)$f$, u, b1));
  x := testh.try(format($f$INSERT INTO public.materials (tenant_id, branch_id, name) VALUES (%L, %L, 'bahan tidur')$f$, u, b2));
  PERFORM testh.expect('E12 nama yang hanya ada pada baris tidak aktif tetap menambah hitungan: ditolak (' || x || ')', x = 'ERR:53400:PLAN_LIMIT|materials|300|300');
  PERFORM testh.saklar(false);
END $t$;

-- G. Tenant di atas batas (turun paket): membaca dan mengedit tetap jalan, tidak bisa menambah, tidak ada data yang berubah (CX-PLAN-14).
DO $t$
DECLARE u uuid; owner_id uuid := gen_random_uuid(); x text; ent text; bid uuid; before_hash text;
BEGIN
  PERFORM testh.saklar(false);
  u := testh.mk('RESTO');
  PERFORM testh.branches(u, 3);
  INSERT INTO public.users (id, tenant_id, role) VALUES (owner_id, u, 'Admin / Owner');
  UPDATE public.tenant_subscriptions SET plan_code = 'UMKM' WHERE tenant_id = u;
  PERFORM testh.saklar(true);
  before_hash := (SELECT md5(string_agg(b::text, '|' ORDER BY id)) FROM public.branches b WHERE tenant_id = u);
  x := testh.try(format($f$INSERT INTO public.branches (tenant_id, code, name) VALUES (%L, 'N', 'Baru')$f$, u));
  PERFORM testh.expect('G1 tambah cabang pada tenant di atas batas ditolak (' || x || ')', x = 'ERR:53400:PLAN_LIMIT|branches|1|3');
  SELECT id INTO bid FROM public.branches WHERE tenant_id = u LIMIT 1;
  x := testh.try(format($f$UPDATE public.branches SET name = 'Diganti' WHERE id = %L$f$, bid));
  PERFORM testh.expect('G2 mengedit cabang pada tenant di atas batas lolos (' || x || ')', x = 'OK');
  x := testh.try(format($f$UPDATE public.branches SET is_active = false WHERE id = %L$f$, bid));
  PERFORM testh.expect('G3 menonaktifkan cabang pada tenant di atas batas lolos (' || x || ')', x = 'OK');
  ent := testh.call_as('authenticated', owner_id, 'public.get_my_entitlements_v1()');
  PERFORM testh.expect('G4 get_my_entitlements_v1 memuat daftar over_limit cabang (' || left(ent, 60) || ')',
    ent NOT LIKE 'ERR:%' AND (ent::jsonb -> 'over_limit') @> '[{"resource":"branches","limit":1,"current":2}]'::jsonb);
  PERFORM testh.expect('G5 tidak ada baris yang dihapus atau ditambah', testh.cnt('branches', u) = 3 AND before_hash IS NOT NULL);
  PERFORM testh.saklar(false);
END $t$;

-- H. Batas NULL tidak pernah menolak; override CUSTOM menang atas paket; tenant tanpa langganan tidak dibatasi.
DO $t$
DECLARE c uuid; o uuid; n uuid; nu uuid; x text; b uuid := gen_random_uuid();
BEGIN
  PERFORM testh.saklar(false);
  c := testh.mk('CUSTOM');
  o := testh.mk('CUSTOM', 'ACTIVE', '{"max_branches": 2, "max_pos_orders_per_day": null}'::jsonb);
  n := testh.mk('CUSTOM', 'ACTIVE', '{"max_branches": null, "max_materials": 5}'::jsonb);
  nu := testh.mk(NULL);
  PERFORM testh.saklar(true);
  x := testh.try(format($f$SELECT testh.branches(%L, 12)$f$, c));
  PERFORM testh.expect('H1 CUSTOM tanpa batas: 12 cabang lolos (' || x || ')', x = 'OK' AND testh.cnt('branches', c) = 12);
  x := testh.try(format($f$SELECT testh.materials_n(%L, %L, 400)$f$, c, b));
  PERFORM testh.expect('H2 CUSTOM tanpa batas: 400 bahan lolos (' || x || ')', x = 'OK');
  x := testh.try(format($f$SELECT testh.branches(%L, 2)$f$, o));
  PERFORM testh.expect('H3 override max_branches = 2: dua cabang lolos (' || x || ')', x = 'OK');
  x := testh.try(format($f$INSERT INTO public.branches (tenant_id, code, name) VALUES (%L, 'O3', 'Tiga')$f$, o));
  PERFORM testh.expect('H4 override menang atas paket: cabang ke-3 ditolak (' || x || ')', x = 'ERR:53400:PLAN_LIMIT|branches|2|2');
  x := testh.try(format($f$SELECT testh.orders_n(%L, 40, now())$f$, o));
  PERFORM testh.expect('H5 override null pada kunci yang disebut: order tidak dibatasi (' || x || ')', x = 'OK');
  x := testh.try(format($f$SELECT testh.branches(%L, 9)$f$, n));
  PERFORM testh.expect('H6 override null eksplisit pada cabang: tak terbatas (' || x || ')', x = 'OK');
  x := testh.try(format($f$SELECT testh.materials_n(%L, %L, 6)$f$, n, b));
  PERFORM testh.expect('H7 override bahan = 5: bahan ke-6 ditolak (' || x || ')', x = 'ERR:53400:PLAN_LIMIT|materials|5|5');
  x := testh.try(format($f$SELECT testh.branches(%L, 30)$f$, nu));
  PERFORM testh.expect('H8 tenant tanpa baris langganan tidak dibatasi (' || x || ')', x = 'OK');
  PERFORM testh.saklar(false);
END $t$;
