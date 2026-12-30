-- Menguji migrasi 20261230000009: barang PO yang tidak datang.
\set ON_ERROR_STOP on

-- Menjalankan beberapa perintah sebagai seorang pengguna, membaca keadaan PO, lalu membatalkan semuanya.
-- Perintah yang gagal hanya membatalkan dirinya sendiri, seperti permintaan terpisah dari aplikasi.
-- Hasil: 'ok|ditolak | bahan:datang/dipesan,... | bahan:tercatat,... | total | status'.
CREATE OR REPLACE FUNCTION pg_temp.coba(p_uid text, p_po bigint, p_sql text[]) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v_hasil text := 'ok'; v_keadaan text; s text;
BEGIN
  BEGIN
    PERFORM set_config('test.uid', p_uid, true);
    FOREACH s IN ARRAY p_sql LOOP
      BEGIN
        SET LOCAL ROLE authenticated;
        EXECUTE s;
      EXCEPTION WHEN OTHERS THEN v_hasil := 'ditolak';
      END;
      RESET ROLE;
      EXIT WHEN v_hasil = 'ditolak';
    END LOOP;
    SELECT concat_ws('|',
      (SELECT string_agg(ii.material_id || ':' || ii.qty || '/' || COALESCE(to_jsonb(ii)->>'ordered_qty', '-'), ',' ORDER BY ii.material_id)
         FROM public.invoice_items ii WHERE ii.invoice_id = p_po),
      COALESCE((SELECT string_agg(material_id || ':' || qty, ',' ORDER BY material_id) FROM public.purchase_entries), '-'),
      (SELECT COALESCE(total::text, '-') FROM public.invoices WHERE id = p_po),
      (SELECT workflow_status FROM public.invoices WHERE id = p_po))
    INTO v_keadaan;
    RAISE EXCEPTION USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN NULL;
  END;
  PERFORM set_config('test.uid', '', true);
  RETURN v_hasil || '|' || v_keadaan;
END $$;

-- Daftar barang untuk jalur Resto: (bahan, jumlah, tanda 0/1).
CREATE OR REPLACE FUNCTION pg_temp.resto(p_po bigint, VARIADIC p numeric[]) RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT public.replace_po_items_v1(%s, %L::jsonb)', p_po,
    jsonb_agg(jsonb_strip_nulls(jsonb_build_object('material_id', p[i], 'qty', p[i + 1], 'unit_price', 100,
      'not_arrived', CASE WHEN p[i + 2] = 1 THEN true END)) ORDER BY i))
  FROM generate_series(1, array_length(p, 1), 3) AS i $$;

-- Daftar barang untuk jalur Central: (id baris, jumlah, tanda 0/1).
CREATE OR REPLACE FUNCTION pg_temp.pusat(VARIADIC p numeric[]) RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT public.check_central_purchase_order_v16(31, ''ON_CHECKED'', NULL, NULL, %L::jsonb, NULL)',
    jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', p[i], 'qty', p[i + 1], 'unit_price', 100,
      'not_arrived', CASE WHEN p[i + 2] = 1 THEN true END)) ORDER BY i))
  FROM generate_series(1, array_length(p, 1), 3) AS i $$;

CREATE OR REPLACE FUNCTION pg_temp.terima(p_po bigint, p_prices text DEFAULT '[]') RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT public.receive_purchase_order_v15(%s, ''11111111-1111-1111-1111-111111111111'', NULL, ''{"photo":"p"}''::jsonb, %L::jsonb)', p_po, p_prices) $$;

DO $check$
DECLARE
  beli    constant text := 'a0000000-0000-0000-0000-000000000001';
  headbar constant text := 'a0000000-0000-0000-0000-000000000005';
  pusat   constant text := 'a0000000-0000-0000-0000-000000000006';
  harga   constant text := '[{"material_id":1,"unit_price":100},{"material_id":5,"unit_price":100}]';
  utuh30  constant text := '1:10/-,5:2/-|-|1200|ON_CHECKED';
  utuh31  constant text := '1:10/-,99:2/-|-|1200|ON_CHECKED';
  utuh32  constant text := '1:10/-,5:2/-|-|1200|VALIDATION_SUPPLIER';
  failures text[] := '{}';
  c record;
  got text;
  total int := 0;
BEGIN
  FOR c IN SELECT * FROM (VALUES
    ('Resto: satu barang tidak datang', headbar, 30, ARRAY[pg_temp.resto(30, 1,10,0, 5,0,1)], 'ok|1:10/10,5:0/2|-|1200|ON_CHECKED'),
    ('Resto: kurang sebagian',          headbar, 30, ARRAY[pg_temp.resto(30, 1,6,0, 5,2,0)], 'ok|1:6/10,5:2/2|-|1200|ON_CHECKED'),
    ('Resto: 0 tanpa tanda',            headbar, 30, ARRAY[pg_temp.resto(30, 1,10,0, 5,0,0)], 'ditolak|' || utuh30),
    ('Resto: semua tidak datang',       headbar, 30, ARRAY[pg_temp.resto(30, 1,0,1, 5,0,1)], 'ditolak|' || utuh30),
    ('Resto: jumlah negatif',           headbar, 30, ARRAY[pg_temp.resto(30, 1,-1,1, 5,2,0)], 'ditolak|' || utuh30),
    ('Resto: disimpan dua kali',        headbar, 30, ARRAY[pg_temp.resto(30, 1,6,0, 5,2,0), pg_temp.resto(30, 1,8,0, 5,0,1)], 'ok|1:8/10,5:0/2|-|1200|ON_CHECKED'),
    ('Resto: centang dibatalkan',       headbar, 30, ARRAY[pg_temp.resto(30, 1,10,0, 5,0,1), pg_temp.resto(30, 1,10,0, 5,2,0)], 'ok|1:10/10,5:2/2|-|1200|ON_CHECKED'),
    ('Resto: tab lama sesudah ditandai', headbar, 30, ARRAY[pg_temp.resto(30, 1,10,0, 5,0,1), pg_temp.resto(30, 1,10,0, 5,0,0)], 'ditolak|1:10/10,5:0/2|-|1200|ON_CHECKED'),
    ('PO belum diperiksa: tanda ditolak', beli,  32, ARRAY[pg_temp.resto(32, 1,10,0, 5,0,1)], 'ditolak|' || utuh32),
    ('PO belum diperiksa: tanpa angka pesanan', beli, 32, ARRAY[pg_temp.resto(32, 1,9,0, 5,2,0)], 'ok|1:9/-,5:2/-|-|1200|VALIDATION_SUPPLIER'),
    ('Resto: PO cabang lain',           headbar,  2, ARRAY[pg_temp.resto(2, 2,0,1)], 'ditolak|2:1/-|-|-|REQUESTED'),
    ('Resto: terima sisanya',           headbar, 30, ARRAY[pg_temp.resto(30, 1,10,0, 5,0,1), pg_temp.terima(30)], 'ok|1:10/10,5:0/2|1:10|1200|ACCEPTED'),
    ('Resto: terima dengan harga, total tanpa yang tidak datang', headbar, 30, ARRAY[pg_temp.resto(30, 1,10,0, 5,0,1), pg_temp.terima(30, harga)], 'ok|1:10/10,5:0/2|1:10|1000|ACCEPTED'),
    ('Resto: terima PO yang semua barisnya 0', headbar, 30, ARRAY['UPDATE public.invoice_items SET ordered_qty = qty, qty = 0 WHERE invoice_id = 30', pg_temp.terima(30)], 'ditolak|1:0/10,5:0/2|-|1200|ON_CHECKED'),
    ('Central: tidak datang tanpa padanan, lalu diterima', pusat, 31, ARRAY[pg_temp.pusat(3101,10,0, 3102,0,1), pg_temp.terima(31)], 'ok|1:10/10,99:0/2|1:10|1000|ACCEPTED'),
    ('Central: 0 tanpa tanda',          pusat,   31, ARRAY[pg_temp.pusat(3101,10,0, 3102,0,0)], 'ditolak|' || utuh31),
    ('Central: semua tidak datang',     pusat,   31, ARRAY[pg_temp.pusat(3101,0,1, 3102,0,1)], 'ditolak|' || utuh31),
    ('Central: disimpan dua kali',      pusat,   31, ARRAY[pg_temp.pusat(3101,6,0, 3102,2,0), pg_temp.pusat(3101,8,0, 3102,0,1)], 'ok|1:8/10,99:0/2|-|800|ON_CHECKED'),
    ('Central: centang dibatalkan',     pusat,   31, ARRAY[pg_temp.pusat(3101,10,0, 3102,0,1), pg_temp.pusat(3101,10,0, 3102,2,0)], 'ok|1:10/10,99:2/2|-|1200|ON_CHECKED'),
    ('Central: barang datang tanpa padanan tetap ditolak saat terima', pusat, 31, ARRAY[pg_temp.pusat(3101,10,0, 3102,2,0), pg_temp.terima(31)], 'ditolak|1:10/10,99:2/2|-|1200|ON_CHECKED'),
    ('Aturan jumlah: 0 tanpa angka pesanan', headbar, 30, ARRAY['UPDATE public.invoice_items SET qty = 0 WHERE id = 3002'], 'ditolak|' || utuh30),
    ('Aturan jumlah: 0 dengan pesanan 0',    headbar, 30, ARRAY['UPDATE public.invoice_items SET qty = 0, ordered_qty = 0 WHERE id = 3002'], 'ditolak|' || utuh30),
    ('Aturan jumlah: pesanan negatif',       headbar, 30, ARRAY['UPDATE public.invoice_items SET ordered_qty = -1 WHERE id = 3002'], 'ditolak|' || utuh30),
    ('Aturan jumlah: 0 dengan pesanan 2',    headbar, 30, ARRAY['UPDATE public.invoice_items SET qty = 0, ordered_qty = 2 WHERE id = 3002'], 'ok|1:10/-,5:0/2|-|1200|ON_CHECKED')
  ) AS t(label, uid, po, stmts, want) LOOP
    total := total + 1;
    got := pg_temp.coba(c.uid, c.po, c.stmts);
    IF got IS DISTINCT FROM c.want THEN failures := failures || format('%s: dapat %s, harus %s', c.label, got, c.want); END IF;
  END LOOP;

  total := total + 1;
  IF NOT COALESCE((SELECT invoice_items->0 ? 'ordered_qty' FROM public.central_rows WHERE id = 31), false) THEN
    failures := failures || 'view Central tidak memuat ordered_qty'::text;
  END IF;

  IF cardinality(failures) > 0 THEN RAISE EXCEPTION E'% dari % kasus tidak sesuai:\n  %', cardinality(failures), total, array_to_string(failures, E'\n  '); END IF;
  RAISE NOTICE '% kasus sesuai', total;
END $check$;
