-- Pakai: psql -v expect=lama|baru. Gagal (exit bukan nol) bila kenyataan tidak sesuai.
\set ON_ERROR_STOP on
SELECT set_config('bv.expect', :'expect', false) \g /dev/null

-- Menjalankan perintah sebagai seorang pengguna lalu membatalkannya.
-- Hasil: jumlah baris yang terbaca atau terubah, atau 'ditolak'.
CREATE OR REPLACE FUNCTION pg_temp.coba(p_uid text, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v_hasil text; n bigint;
BEGIN
  BEGIN
    PERFORM set_config('test.uid', p_uid, true);
    SET LOCAL ROLE authenticated;
    EXECUTE p_sql;
    GET DIAGNOSTICS n = ROW_COUNT;
    v_hasil := n::text;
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
  opened boolean := current_setting('bv.expect') = 'baru';
  beli     constant text := 'a0000000-0000-0000-0000-000000000001';
  beli_none constant text := 'a0000000-0000-0000-0000-000000000002';
  beli_off constant text := 'a0000000-0000-0000-0000-000000000003';
  bar      constant text := 'a0000000-0000-0000-0000-000000000004';
  headbar  constant text := 'a0000000-0000-0000-0000-000000000005';
  central  constant text := 'a0000000-0000-0000-0000-000000000006';
  beli_t2  constant text := 'a0000000-0000-0000-0000-000000000007';
  line_b   constant text := 'INSERT INTO public.invoice_items (invoice_id, tenant_id, branch_id, material_id, qty, unit_price) VALUES (%s, ''11111111-1111-1111-1111-111111111111'', ''bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'', %s, 2, 50)';
  failures text[] := '{}';
  c record;
  got text;
  want text;
  total int := 0;
BEGIN
  FOR c IN SELECT * FROM (VALUES
    -- label, pengguna, perintah, hasil sebelum, hasil sesudah
    -- Baca
    ('Purchasing baca baris PO cabang lain',        beli, 'SELECT 1 FROM public.invoice_items WHERE invoice_id = 2', '0', '1'),
    ('Purchasing baca bahan cabang lain',           beli, 'SELECT 1 FROM public.materials WHERE id = 2', '0', '1'),
    ('Purchasing baca supplier cabang lain',        beli, 'SELECT 1 FROM public.suppliers WHERE id = 2', '0', '1'),
    ('Purchasing baca baris PO cabang sendiri',     beli, 'SELECT 1 FROM public.invoice_items WHERE invoice_id = 1', '1', '1'),
    ('Purchasing baca baris PO tenant lain',        beli, 'SELECT 1 FROM public.invoice_items WHERE invoice_id = 7', '0', '0'),
    ('Purchasing baca bahan tenant lain',           beli, 'SELECT 1 FROM public.materials WHERE id = 3', '0', '0'),
    ('Purchasing baca supplier tenant lain',        beli, 'SELECT 1 FROM public.suppliers WHERE id = 3', '0', '0'),
    ('Purchasing tanpa cabang baca baris PO',       beli_none, 'SELECT 1 FROM public.invoice_items WHERE invoice_id = 2', '0', '0'),
    ('Purchasing tanpa cabang baca bahan',          beli_none, 'SELECT 1 FROM public.materials WHERE id = 2', '0', '0'),
    ('Purchasing nonaktif baca bahan',              beli_off, 'SELECT 1 FROM public.materials WHERE id = 2', '0', '0'),
    ('Bar baca bahan cabang lain',                  bar, 'SELECT 1 FROM public.materials WHERE id = 2', '0', '0'),
    ('Head Bar baca baris PO cabang lain',          headbar, 'SELECT 1 FROM public.invoice_items WHERE invoice_id = 2', '0', '0'),
    ('Central baca supplier cabang lain',           central, 'SELECT 1 FROM public.suppliers WHERE id = 2', '0', '0'),
    ('Central baca baris PO CENTRAL cabang lain',   central, 'SELECT 1 FROM public.invoice_items WHERE invoice_id = 9', '0', '0'),
    -- Simpan tinjauan: hapus baris lalu tulis ulang, seperti aplikasi
    ('Purchasing hapus baris PO cabang lain',       beli, 'DELETE FROM public.invoice_items WHERE invoice_id = 2', '0', '1'),
    ('Purchasing tambah baris PO cabang lain',      beli, format(line_b, 2, 4), 'ditolak', '1'),
    ('Purchasing tulis ulang baris PO cabang lain', beli, 'DELETE FROM public.invoice_items WHERE invoice_id = 2; ' || format(line_b, 2, 2), 'ditolak', '1'),
    ('Purchasing ubah baris PO saat validasi supplier', beli, 'DELETE FROM public.invoice_items WHERE invoice_id = 8', '0', '1'),
    -- Urutan asli aplikasi: status jadi SENT dulu, baru baris ditulis ulang
    ('Purchasing tulis ulang baris setelah status SENT', beli, 'DELETE FROM public.invoice_items WHERE invoice_id = 10; ' || format(line_b, 10, 2), 'ditolak', '1'),
    -- Batas tulis
    ('PO sudah diterima: hapus',                    beli, 'DELETE FROM public.invoice_items WHERE invoice_id = 3', '0', '0'),
    ('PO sudah diterima: tambah',                   beli, format(line_b, 3, 4), 'ditolak', 'ditolak'),
    ('PO dibatalkan: hapus',                        beli, 'DELETE FROM public.invoice_items WHERE invoice_id = 4', '0', '0'),
    ('PO sedang diperiksa penerima: hapus',         beli, 'DELETE FROM public.invoice_items WHERE invoice_id = 5', '0', '0'),
    ('PO ditutup ditolak: tambah',                  beli, format(line_b, 6, 4), 'ditolak', 'ditolak'),
    ('tambah bahan cabang lain ke PO',              beli, format(line_b, 2, 1), 'ditolak', 'ditolak'),
    ('baris cabang lain ditempel ke PO cabang sendiri', beli, format(line_b, 1, 4), 'ditolak', 'ditolak'),
    ('Purchasing tanpa cabang hapus baris',         beli_none, 'DELETE FROM public.invoice_items WHERE invoice_id = 2', '0', '0'),
    ('Purchasing tenant lain hapus baris',          beli_t2, 'DELETE FROM public.invoice_items WHERE invoice_id = 2', '0', '0'),
    ('Bar hapus baris PO cabang lain',              bar, 'DELETE FROM public.invoice_items WHERE invoice_id = 2', '0', '0'),
    ('Head Bar tambah baris cabang lain',           headbar, format(line_b, 2, 4), 'ditolak', 'ditolak'),
    -- Stok dan master tetap milik cabang sendiri
    ('Purchasing ubah bahan cabang lain',           beli, 'UPDATE public.materials SET name = ''x'' WHERE id = 2', '0', '0'),
    ('Purchasing hapus bahan cabang lain',          beli, 'DELETE FROM public.materials WHERE id = 4', '0', '0'),
    ('Purchasing ubah supplier cabang lain',        beli, 'UPDATE public.suppliers SET name = ''x'' WHERE id = 2', '0', '0'),
    ('Purchasing tambah supplier cabang lain',      beli, 'INSERT INTO public.suppliers (tenant_id, branch_id, name) VALUES (''11111111-1111-1111-1111-111111111111'', ''bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'', ''x'')', 'ditolak', 'ditolak')
  ) AS t(label, uid, sql, lama, baru) LOOP
    total := total + 1;
    got := pg_temp.coba(c.uid, c.sql);
    want := CASE WHEN opened THEN c.baru ELSE c.lama END;
    IF got IS DISTINCT FROM want THEN failures := failures || format('%s: dapat %s, harus %s', c.label, got, want); END IF;
  END LOOP;
  IF cardinality(failures) > 0 THEN RAISE EXCEPTION E'% dari % kasus tidak sesuai:\n  %', cardinality(failures), total, array_to_string(failures, E'\n  '); END IF;
  RAISE NOTICE '% kasus sesuai (%)', total, current_setting('bv.expect');
END $check$;
