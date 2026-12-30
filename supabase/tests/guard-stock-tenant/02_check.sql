-- Pakai: psql -v expect=terbuka|tertutup. Gagal (exit bukan nol) bila kenyataan tidak sesuai.
\set ON_ERROR_STOP on
SELECT set_config('bv.expect', :'expect', false) \g /dev/null

-- Menjalankan satu perintah sebagai seorang pengguna, mengembalikan 'jalan' atau 'ditolak', lalu membatalkannya.
-- p_via_login = true: lewat role authenticated (memanggil RPC). false: seperti di dalam fungsi SECURITY DEFINER.
CREATE OR REPLACE FUNCTION pg_temp.coba(p_uid text, p_via_login boolean, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v_rows bigint; v_hasil text;
BEGIN
  BEGIN
    PERFORM set_config('test.uid', p_uid, true);
    IF p_via_login THEN SET LOCAL ROLE authenticated; END IF;
    EXECUTE p_sql;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_hasil := CASE WHEN v_rows > 0 THEN 'jalan' ELSE 'tidak berefek' END;
    RAISE EXCEPTION USING ERRCODE = 'P0099';
  EXCEPTION
    WHEN insufficient_privilege THEN v_hasil := 'ditolak';
    WHEN SQLSTATE 'P0099' THEN NULL;
  END;
  PERFORM set_config('test.uid', '', true);
  RETURN v_hasil;
END $$;

DO $check$
DECLARE
  open_state boolean := current_setting('bv.expect') = 'terbuka';
  owner_a constant text := 'a0000000-0000-0000-0000-000000000001';
  bar_a   constant text := 'a0000000-0000-0000-0000-000000000002';
  owner_b constant text := 'b0000000-0000-0000-0000-000000000001';
  root    constant text := 'c0000000-0000-0000-0000-000000000001';
  tenant_a constant text := 'aaaaaaaa-0000-0000-0000-000000000000';
  tenant_b constant text := 'bbbbbbbb-0000-0000-0000-000000000000';
  failures text[] := '{}';
  c record;
  got text;
BEGIN
  -- Lintas perusahaan: Owner B terhadap stok A.
  FOR c IN SELECT * FROM (VALUES
    ('D3 potong lewat deduct_stock_atomic', true,  'SELECT public.deduct_stock_atomic(1, 90)'),
    ('D3 potong lewat FEFO',                true,  format('SELECT public.atomic_deduct_fefo(%L, 1, 60, ''RESTO'')', tenant_b)),
    ('ubah stok bahan',                     false, 'UPDATE public.materials SET qty_resto = 0 WHERE id = 1'),
    ('ubah stok batch',                     false, 'UPDATE public.material_batches SET qty_resto = 0 WHERE id = 1'),
    ('menambah bahan ke A',                 false, format('INSERT INTO public.materials (id, tenant_id, name) VALUES (9, %L, ''selipan'')', tenant_a)),
    ('menghapus bahan A',                   false, 'DELETE FROM public.materials WHERE id = 1'),
    ('memindahkan bahan B ke A',            false, format('UPDATE public.materials SET tenant_id = %L WHERE id = 2', tenant_a)),
    ('mengambil alih bahan A',              false, format('UPDATE public.materials SET tenant_id = %L WHERE id = 1', tenant_b))
  ) AS t(label, via_login, sql) LOOP
    got := pg_temp.coba(owner_b, c.via_login, c.sql);
    IF got <> (CASE WHEN open_state THEN 'jalan' ELSE 'ditolak' END) THEN failures := failures || format('%s: %s', c.label, got); END IF;
  END LOOP;

  -- Kontrol: alur sah harus tetap jalan sebelum maupun sesudah migrasi.
  FOR c IN SELECT * FROM (VALUES
    ('Owner A potong stok sendiri',          owner_a, true,  'SELECT public.deduct_stock_atomic(1, 5)'),
    ('staf Bar A potong lewat FEFO',         bar_a,   true,  format('SELECT public.atomic_deduct_fefo(%L, 1, 5, ''RESTO'')', tenant_a)),
    ('staf Bar A mengembalikan stok',        bar_a,   true,  'SELECT public.deduct_stock_atomic(1, -5)'),
    ('Owner A menambah bahan sendiri',       owner_a, false, format('INSERT INTO public.materials (id, tenant_id, name) VALUES (8, %L, ''baru'')', tenant_a)),
    ('Owner A menghapus bahan sendiri',      owner_a, false, 'DELETE FROM public.materials WHERE id = 1'),
    ('Super Admin mengubah stok perusahaan', root,    false, 'UPDATE public.materials SET qty_resto = 1 WHERE id = 1'),
    ('proses server tanpa sesi pengguna',    '',      false, 'UPDATE public.materials SET qty_resto = 1 WHERE id = 1')
  ) AS t(label, uid, via_login, sql) LOOP
    got := pg_temp.coba(c.uid, c.via_login, c.sql);
    IF got <> 'jalan' THEN failures := failures || format('%s: %s', c.label, got); END IF;
  END LOOP;

  IF cardinality(failures) > 0 THEN
    RAISE EXCEPTION 'GAGAL (diharapkan %): %', current_setting('bv.expect'), array_to_string(failures, '; ');
  END IF;
  RAISE NOTICE 'OK: %', CASE WHEN open_state THEN 'D3 bisa direproduksi, alur sah jalan' ELSE 'lintas perusahaan ditolak, alur sah jalan' END;
END
$check$;
