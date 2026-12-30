-- Pakai: psql -v expect=lama|tutup. Gagal (exit bukan nol) bila kenyataan tidak sesuai.
\set ON_ERROR_STOP on
SELECT set_config('bv.expect', :'expect', false) \g /dev/null

-- Menjalankan satu perintah sebagai seorang pengguna lalu membatalkannya. Hasil: 'jalan' atau 'ditolak'.
CREATE OR REPLACE FUNCTION pg_temp.coba(p_uid text, p_via_login boolean, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v_hasil text;
BEGIN
  BEGIN
    PERFORM set_config('test.uid', p_uid, true);
    IF p_via_login THEN SET LOCAL ROLE authenticated; END IF;
    EXECUTE p_sql;
    v_hasil := 'jalan';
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
  closed boolean := current_setting('bv.expect') = 'tutup';
  owner_x   constant text := 'a0000000-0000-0000-0000-000000000001';
  bar_a     constant text := 'a0000000-0000-0000-0000-000000000002';
  bar_none  constant text := 'a0000000-0000-0000-0000-000000000003';
  beli_none constant text := 'a0000000-0000-0000-0000-000000000004';
  bar_off   constant text := 'a0000000-0000-0000-0000-000000000005';
  root      constant text := 'c0000000-0000-0000-0000-000000000001';
  no_profile constant text := 'd0000000-0000-0000-0000-000000000001';
  failures text[] := '{}';
  c record;
  got text;
  want text;
BEGIN
  FOR c IN SELECT * FROM (VALUES
    -- label, pengguna, lewat login, perintah, hasil sebelum, hasil sesudah
    ('Bar tanpa cabang memotong bahan cabang',            bar_none,  true,  'SELECT public.uji_potong(1)', 'jalan', 'ditolak'),
    ('Purchasing tanpa cabang memotong bahan cabang',     beli_none, true,  'SELECT public.uji_potong(2)', 'jalan', 'ditolak'),
    ('Purchasing tanpa cabang menambah kartu stok',       beli_none, true,  'SELECT public.uji_kartu(1)',  'jalan', 'ditolak'),
    ('Purchasing tanpa cabang memotong bahan tanpa cabang', beli_none, true, 'SELECT public.uji_potong(3)', 'jalan', 'ditolak'),
    ('akun nonaktif memotong bahan cabangnya',            bar_off,   true,  'SELECT public.uji_potong(1)', 'jalan', 'ditolak'),
    ('akun tanpa profil memotong bahan cabang',           no_profile, true, 'SELECT public.uji_potong(1)', 'jalan', 'ditolak'),
    ('Bar memotong bahan cabangnya',                      bar_a,     true,  'SELECT public.uji_potong(1)', 'jalan', 'jalan'),
    ('Bar menambah kartu untuk bahan cabangnya',          bar_a,     true,  'SELECT public.uji_kartu(1)',  'jalan', 'jalan'),
    ('Bar memotong bahan cabang lain',                    bar_a,     true,  'SELECT public.uji_potong(2)', 'ditolak', 'ditolak'),
    ('Bar menambah kartu untuk bahan cabang lain',        bar_a,     true,  'SELECT public.uji_kartu(2)',  'ditolak', 'ditolak'),
    ('Owner tanpa cabang memotong bahan cabang',          owner_x,   true,  'SELECT public.uji_potong(2)', 'jalan', 'jalan'),
    ('Superadmin tanpa cabang memotong bahan cabang',     root,      true,  'SELECT public.uji_potong(1)', 'jalan', 'jalan'),
    ('proses server tanpa identitas mengubah bahan',      '',        false, 'UPDATE public.materials SET qty_resto = 1 WHERE id = 1', 'jalan', 'jalan')
  ) AS t(label, uid, via_login, sql, before_, after_) LOOP
    got := pg_temp.coba(c.uid, c.via_login, c.sql);
    want := CASE WHEN closed THEN c.after_ ELSE c.before_ END;
    IF got IS DISTINCT FROM want THEN failures := failures || format('%s: %s', c.label, got); END IF;
  END LOOP;

  -- CREATE OR REPLACE tidak boleh menghilangkan hak pemilik dan search_path fungsi.
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'bv2_enforce_branch_integrity' AND prosecdef
      AND array_to_string(proconfig, ',') = 'search_path=public, pg_temp') THEN
    failures := failures || 'atribut fungsi berubah'::text;
  END IF;

  IF cardinality(failures) > 0 THEN
    RAISE EXCEPTION 'GAGAL (diharapkan %): %', current_setting('bv.expect'), array_to_string(failures, E'\n  ');
  END IF;
  RAISE NOTICE 'LULUS: keadaan %', current_setting('bv.expect');
END $check$;
