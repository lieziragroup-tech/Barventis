-- Pakai: psql -v expect=awal|jejak|tertutup|lama|mati. Gagal (exit bukan nol) bila kenyataan tidak sesuai.
\set ON_ERROR_STOP on
SELECT set_config('bv.expect', :'expect', false) \g /dev/null

-- Menjalankan satu perintah sebagai seorang pengguna lalu membatalkannya.
-- p_via_login = true: tulisan langsung atau RPC dari aplikasi (role authenticated). false: pemilik database atau server.
-- Hasil: 'jalan', 'tidak berefek', 'ditolak', atau isi p_lihat yang dibaca sebelum pembatalan.
CREATE OR REPLACE FUNCTION pg_temp.coba(p_uid text, p_via_login boolean, p_sql text, p_lihat text DEFAULT NULL) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v_rows bigint; v_hasil text;
BEGIN
  BEGIN
    PERFORM set_config('test.uid', p_uid, true);
    IF p_via_login THEN SET LOCAL ROLE authenticated; END IF;
    EXECUTE p_sql;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_hasil := CASE WHEN v_rows > 0 THEN 'jalan' ELSE 'tidak berefek' END;
    IF p_lihat IS NOT NULL THEN RESET ROLE; EXECUTE p_lihat INTO v_hasil; END IF;
    RAISE EXCEPTION USING ERRCODE = 'P0099';
  EXCEPTION
    WHEN insufficient_privilege OR check_violation THEN v_hasil := 'ditolak';
    WHEN SQLSTATE 'P0099' THEN NULL;
  END;
  PERFORM set_config('test.uid', '', true);
  RETURN v_hasil;
END $$;

DO $check$
DECLARE
  expect text := current_setting('bv.expect');
  trail boolean := current_setting('bv.expect') IN ('jejak', 'tertutup', 'lama', 'mati');
  closed boolean := current_setting('bv.expect') IN ('tertutup', 'lama', 'mati');
  legacy_closed boolean := current_setting('bv.expect') IN ('lama', 'mati');
  unused_closed boolean := current_setting('bv.expect') = 'mati';
  owner_a constant text := 'a0000000-0000-0000-0000-000000000001';
  bar_a   constant text := 'a0000000-0000-0000-0000-000000000002';
  root    constant text := 'c0000000-0000-0000-0000-000000000001';
  tanpa_profil constant text := 'd0000000-0000-0000-0000-000000000001';
  new_material constant text := 'INSERT INTO public.materials (tenant_id, branch_id, name, qty_resto) VALUES (''aaaaaaaa-0000-0000-0000-000000000000'', ''aaaaaaaa-1111-0000-0000-000000000000'', ''baru'', %s)';
  new_card constant text := 'INSERT INTO public.transactions (tenant_id, branch_id, material_id, type, qty) VALUES (''aaaaaaaa-0000-0000-0000-000000000000'', ''aaaaaaaa-1111-0000-0000-000000000000'', 1, ''OUT'', -1)';
  failures text[] := '{}';
  c record;
  got text;
  want text;
BEGIN
  -- Jalur diam-diam: terbuka sebelum tahap 2, ditolak sesudahnya.
  FOR c IN SELECT * FROM (VALUES
    ('staf menaikkan stok resto langsung',       bar_a,   true,  'UPDATE public.materials SET qty_resto = 150 WHERE id = 1'),
    ('staf menaikkan stok central langsung',     bar_a,   true,  'UPDATE public.materials SET qty_central = 60 WHERE id = 1'),
    ('staf membuat bahan baru berstok',          bar_a,   true,  format(new_material, 10)),
    ('staf mengubah kartu stok langsung',        bar_a,   true,  'UPDATE public.transactions SET qty = -1 WHERE id = 10'),
    ('staf menghapus kartu stok langsung',       bar_a,   true,  'DELETE FROM public.transactions WHERE id = 10'),
    ('staf memotong angka negatif',              bar_a,   true,  'SELECT public.deduct_stock_atomic(1, -5)'),
    ('staf lewat add_stock_atomic lama',         bar_a,   true,  'SELECT public.add_stock_atomic(1, 5)'),
    ('potong dengan jumlah kosong (Owner pun)',  owner_a, true,  'SELECT public.deduct_stock_atomic(1, NULL)'),
    ('potong dengan NaN (Owner pun)',            owner_a, true,  'SELECT public.deduct_stock_atomic(1, ''NaN'')'),
    ('pecah bahan dengan sumber negatif',        owner_a, false, 'INSERT INTO public.zero_waste_splits (source_qty) VALUES (-5)'),
    ('pecah bahan dengan sumber nol',            owner_a, false, 'INSERT INTO public.zero_waste_splits (source_qty) VALUES (0)')
  ) AS t(label, uid, via_login, sql) LOOP
    got := pg_temp.coba(c.uid, c.via_login, c.sql);
    IF got <> (CASE WHEN closed THEN 'ditolak' ELSE 'jalan' END) THEN failures := failures || format('%s: %s', c.label, got); END IF;
  END LOOP;

  got := has_function_privilege('authenticated', 'public.bv_upsert_material_v13(uuid,uuid,character varying,character varying,character varying,bigint,character varying,character varying,bigint,numeric,numeric,numeric,numeric,numeric,boolean,boolean,boolean,boolean,character varying,character varying)', 'EXECUTE')::text;
  IF got <> (NOT closed)::text THEN failures := failures || format('bv_upsert_material_v13 bisa dipanggil login: %s', got); END IF;

  -- Susulan D5: fungsi POS lama dan angka NaN. Terbuka sampai migrasi susulan diterapkan.
  FOR c IN SELECT * FROM (VALUES
    ('staf menyetel stok lewat bulk_pos_sync',          bar_a,   true,  'SELECT public.bulk_pos_sync(''aaaaaaaa-0000-0000-0000-000000000000'', NULL, ''[]'', ''[{"id":1,"qty_resto":999}]'', NULL, NULL)'),
    ('staf menaikkan stok lewat sync_pos_batch_atomic', bar_a,   true,  'SELECT public.sync_pos_batch_atomic(''aaaaaaaa-0000-0000-0000-000000000000'', NULL, ''[{"material_id":1,"deduct_qty":-5}]'', ''[]'', ''{}'')'),
    ('staf memanggil process_pos_sync_atomic',          bar_a,   true,  'SELECT public.process_pos_sync_atomic(''aaaaaaaa-0000-0000-0000-000000000000'', ''[]'', NULL, NULL)'),
    ('staf memanggil batch_deduct_stock_atomic',        bar_a,   true,  'SELECT public.batch_deduct_stock_atomic(''[]'')'),
    ('stok jadi NaN lewat fungsi server',               bar_a,   true,  'SELECT public.uji_potong(1, ''NaN'')'),
    ('stok jadi NaN ditulis Owner',                     owner_a, true,  'UPDATE public.materials SET qty_central = ''NaN'' WHERE id = 1')
  ) AS t(label, uid, via_login, sql) LOOP
    got := pg_temp.coba(c.uid, c.via_login, c.sql);
    IF got <> (CASE WHEN legacy_closed THEN 'ditolak' ELSE 'jalan' END) THEN failures := failures || format('%s: %s', c.label, got); END IF;
  END LOOP;

  -- D21: pecah bahan lama dan potong FEFO, tidak dipanggil aplikasi. Terbuka sampai migrasinya diterapkan.
  FOR c IN SELECT * FROM (VALUES
    ('staf menambah stok lewat pecah bahan lama', bar_a,   true, 'SELECT public.atomic_split_material_zero_waste_v18(''aaaaaaaa-0000-0000-0000-000000000000'', ''aaaaaaaa-1111-0000-0000-000000000000'', 1, 1, ''[{"material_id":1,"qty":1000000}]'', NULL, NULL)'),
    ('staf memotong lewat atomic_deduct_fefo',    bar_a,   true, 'SELECT public.atomic_deduct_fefo(''aaaaaaaa-0000-0000-0000-000000000000'', 1, 1, ''RESTO'')'),
    ('Owner memanggil pecah bahan lama',          owner_a, true, 'SELECT public.atomic_split_material_zero_waste_v18(''aaaaaaaa-0000-0000-0000-000000000000'', NULL, 1, 1, ''[]'', NULL, NULL)')
  ) AS t(label, uid, via_login, sql) LOOP
    got := pg_temp.coba(c.uid, c.via_login, c.sql);
    IF got <> (CASE WHEN unused_closed THEN 'ditolak' ELSE 'jalan' END) THEN failures := failures || format('%s: %s', c.label, got); END IF;
  END LOOP;

  -- Kontrol: alur sah harus jalan di semua keadaan.
  FOR c IN SELECT * FROM (VALUES
    ('staf menurunkan stok langsung',            bar_a,   true,  'UPDATE public.materials SET qty_resto = 90 WHERE id = 1'),
    ('staf mengubah nama bahan',                 bar_a,   true,  'UPDATE public.materials SET name = ''Susu UHT'', qty_resto = 100 WHERE id = 1'),
    ('staf membuat bahan baru tanpa stok',       bar_a,   true,  format(new_material, 0)),
    ('staf mencatat kartu stok baru',            bar_a,   true,  new_card),
    ('staf menambah stok lewat fungsi server',   bar_a,   true,  'SELECT public.uji_tambah_stok(1, 5)'),
    ('staf membatalkan lewat fungsi server',     bar_a,   true,  'SELECT public.uji_batal_kartu(10)'),
    ('staf memotong stok biasa',                 bar_a,   true,  'SELECT public.deduct_stock_atomic(1, 5)'),
    ('staf menghapus bahan (kartu ikut kosong)', bar_a,   true,  'DELETE FROM public.materials WHERE id = 1'),
    ('Owner menaikkan stok langsung',            owner_a, true,  'UPDATE public.materials SET qty_resto = 150 WHERE id = 1'),
    ('Owner membuat bahan baru berstok',         owner_a, true,  format(new_material, 10)),
    ('Owner mengubah kartu stok',                owner_a, true,  'UPDATE public.transactions SET qty = -1 WHERE id = 10'),
    ('Owner menghapus kartu stok',               owner_a, true,  'DELETE FROM public.transactions WHERE id = 10'),
    ('Owner memotong angka negatif',             owner_a, true,  'SELECT public.deduct_stock_atomic(1, -5)'),
    ('Super Admin menaikkan stok langsung',      root,    true,  'UPDATE public.materials SET qty_resto = 150 WHERE id = 1'),
    ('server tanpa login menaikkan stok',        '',      false, 'UPDATE public.materials SET qty_resto = 150 WHERE id = 1'),
    ('server tanpa login menghapus kartu',       '',      false, 'DELETE FROM public.transactions WHERE id = 10'),
    ('akun tanpa profil tetap bisa menulis kartu lewat server', tanpa_profil, false, new_card),
    ('pecah bahan dengan sumber positif',        owner_a, false, 'INSERT INTO public.zero_waste_splits (source_qty) VALUES (1)'),
    ('staf memotong stok lewat fungsi server',   bar_a,   true,  'SELECT public.uji_potong(1, 5)')
  ) AS t(label, uid, via_login, sql) LOOP
    got := pg_temp.coba(c.uid, c.via_login, c.sql);
    IF got <> 'jalan' THEN failures := failures || format('%s: %s', c.label, got); END IF;
  END LOOP;

  -- Jejak kartu stok (tahap 1).
  got := pg_temp.coba(owner_a, true, 'UPDATE public.transactions SET qty = -1 WHERE id = 10', format(
    'SELECT count(*)::text FROM public.audit_logs WHERE table_name = ''transactions'' AND action = ''UPDATE'' AND record_id = 10 AND user_id = %L AND old_data->>''qty'' = ''-5'' AND new_data->>''qty'' = ''-1''', owner_a));
  want := CASE WHEN trail THEN '1' ELSE '0' END;
  IF got <> want THEN failures := failures || format('jejak ubah kartu: %s, harus %s', got, want); END IF;

  got := pg_temp.coba(bar_a, true, 'SELECT public.uji_batal_kartu(10)', format(
    'SELECT count(*)::text FROM public.audit_logs WHERE table_name = ''transactions'' AND action = ''DELETE'' AND record_id = 10 AND user_id = %L AND old_data->>''material_id'' = ''1''', bar_a));
  IF got <> want THEN failures := failures || format('jejak hapus kartu lewat fungsi server: %s, harus %s', got, want); END IF;

  got := pg_temp.coba(bar_a, true, 'SELECT public.uji_tambah_stok(1, 5)',
    'SELECT coalesce((SELECT created_by::text FROM public.transactions ORDER BY id DESC LIMIT 1), ''kosong'')');
  want := CASE WHEN trail THEN bar_a ELSE 'kosong' END;
  IF got <> want THEN failures := failures || format('pelaku kartu dari fungsi server: %s, harus %s', got, want); END IF;

  got := pg_temp.coba(bar_a, true, format('INSERT INTO public.transactions (tenant_id, branch_id, material_id, type, qty, created_by) VALUES (''aaaaaaaa-0000-0000-0000-000000000000'', ''aaaaaaaa-1111-0000-0000-000000000000'', 1, ''OUT'', -1, %L)', owner_a),
    'SELECT created_by::text FROM public.transactions ORDER BY id DESC LIMIT 1');
  IF got <> owner_a THEN failures := failures || format('pelaku yang sudah diisi tidak boleh ditimpa: %s', got); END IF;

  IF array_length(failures, 1) > 0 THEN
    RAISE EXCEPTION 'GAGAL (diharapkan %): %', expect, array_to_string(failures, E'\n  ');
  END IF;
  RAISE NOTICE 'LULUS: keadaan %', expect;
END $check$;
