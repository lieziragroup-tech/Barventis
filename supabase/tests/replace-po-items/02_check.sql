-- Menguji public.replace_po_items_v1: baris PO diganti utuh atau tidak sama sekali, dengan hak si pemanggil.
\set ON_ERROR_STOP on

-- Menjalankan fungsi sebagai seorang pengguna, membaca isi PO sesudahnya, lalu membatalkan semuanya.
-- Hasil: 'ok|bahan:jumlah,...' atau 'ditolak|bahan:jumlah,...'.
CREATE OR REPLACE FUNCTION pg_temp.coba(p_uid text, p_po bigint, p_items jsonb) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v_hasil text; v_isi text;
BEGIN
  BEGIN
    BEGIN
      PERFORM set_config('test.uid', p_uid, true);
      SET LOCAL ROLE authenticated;
      PERFORM public.replace_po_items_v1(p_po, p_items);
      v_hasil := 'ok';
    EXCEPTION WHEN OTHERS THEN v_hasil := 'ditolak';
    END;
    RESET ROLE;
    SELECT string_agg(material_id || ':' || qty, ',' ORDER BY material_id) INTO v_isi FROM public.invoice_items WHERE invoice_id = p_po;
    RAISE EXCEPTION USING ERRCODE = 'P0099';
  EXCEPTION WHEN SQLSTATE 'P0099' THEN NULL;
  END;
  PERFORM set_config('test.uid', '', true);
  RETURN v_hasil || '|' || COALESCE(v_isi, 'KOSONG');
END $$;

CREATE OR REPLACE FUNCTION pg_temp.baris(VARIADIC p numeric[]) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_agg(jsonb_build_object('material_id', p[i], 'qty', p[i + 1], 'unit_price', 100) ORDER BY i)
  FROM generate_series(1, array_length(p, 1), 2) AS i $$;

DO $check$
DECLARE
  beli     constant text := 'a0000000-0000-0000-0000-000000000001';
  beli_off constant text := 'a0000000-0000-0000-0000-000000000003';
  bar      constant text := 'a0000000-0000-0000-0000-000000000004';
  headbar  constant text := 'a0000000-0000-0000-0000-000000000005';
  beli_t2  constant text := 'a0000000-0000-0000-0000-000000000007';
  owner    constant text := 'a0000000-0000-0000-0000-000000000008';
  utuh     constant text := 'ditolak|1:1,5:1';
  failures text[] := '{}';
  c record;
  got text;
  total int := 0;
BEGIN
  FOR c IN SELECT * FROM (VALUES
    ('Head Bar menyimpan checklist',              headbar, 20, pg_temp.baris(1, 3, 5, 4), 'ok|1:3,5:4'),
    ('Bar menyimpan checklist',                   bar,     20, pg_temp.baris(1, 2, 5, 2), 'ok|1:2,5:2'),
    ('satu jumlah 0 (D25)',                       headbar, 20, pg_temp.baris(1, 3, 5, 0), utuh),
    ('semua jumlah 0',                            headbar, 20, pg_temp.baris(1, 0, 5, 0), utuh),
    ('jumlah negatif',                            headbar, 20, pg_temp.baris(1, -1, 5, 1), utuh),
    ('harga negatif',                             headbar, 20, '[{"material_id":1,"qty":1,"unit_price":-1}]'::jsonb, utuh),
    ('daftar kosong',                             headbar, 20, '[]'::jsonb, utuh),
    ('daftar tidak dikirim',                      headbar, 20, NULL::jsonb, utuh),
    ('bahan ganda',                               headbar, 20, pg_temp.baris(1, 1, 1, 2), utuh),
    ('bahan tidak ada',                           headbar, 20, pg_temp.baris(1, 1, 999, 1), utuh),
    ('Head Bar PO cabang lain',                   headbar,  2, pg_temp.baris(2, 9), 'ditolak|2:1'),
    ('Purchasing PO cabang lain yang diproses',   beli,     2, pg_temp.baris(2, 5, 4, 1), 'ok|2:5,4:1'),
    ('Purchasing PO cabang lain, jumlah 0',       beli,     2, pg_temp.baris(2, 0), 'ditolak|2:1'),
    ('Purchasing PO sudah diterima',              beli,     3, pg_temp.baris(2, 9), 'ditolak|2:1'),
    ('Purchasing PO sedang diperiksa penerima',   beli,     5, pg_temp.baris(2, 9), 'ditolak|2:1'),
    ('Purchasing bahan cabang lain',              beli,     2, pg_temp.baris(1, 1), 'ditolak|2:1'),
    ('Purchasing nonaktif',                       beli_off, 20, pg_temp.baris(1, 9), utuh),
    ('Purchasing tenant lain',                    beli_t2, 20, pg_temp.baris(1, 9), utuh),
    ('Owner PO cabang lain',                      owner,    2, pg_temp.baris(2, 7), 'ok|2:7'),
    ('PO tidak ada',                              headbar, 999, pg_temp.baris(1, 1), 'ditolak|KOSONG')
  ) AS t(label, uid, po, items, want) LOOP
    total := total + 1;
    got := pg_temp.coba(c.uid, c.po, c.items);
    IF got IS DISTINCT FROM c.want THEN failures := failures || format('%s: dapat %s, harus %s', c.label, got, c.want); END IF;
  END LOOP;

  total := total + 1;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'replace_po_items_v1') THEN failures := failures || 'fungsi belum ada'::text;
  ELSIF has_function_privilege('anon', 'public.replace_po_items_v1(bigint,jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.replace_po_items_v1(bigint,jsonb)', 'EXECUTE') THEN
    failures := failures || 'hak jalankan salah: anon harus tidak boleh, authenticated harus boleh'::text;
  END IF;

  IF cardinality(failures) > 0 THEN RAISE EXCEPTION E'% dari % kasus tidak sesuai:\n  %', cardinality(failures), total, array_to_string(failures, E'\n  '); END IF;
  RAISE NOTICE '% kasus sesuai', total;
END $check$;
