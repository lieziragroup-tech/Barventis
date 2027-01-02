-- :expect = terbuka (sebelum migrasi atau sesudah rollback) | terjaga (sesudah migrasi)
SELECT set_config('test.expect', :'expect', false);
DO $$
DECLARE
  k record; hasil text; harap text; gagal int := 0; n int := 0;
  wit date := (now() AT TIME ZONE 'Asia/Jayapura')::date;
BEGIN
  FOR k IN SELECT * FROM (VALUES
    ('closing besok', format('INSERT INTO public.daily_inventories(date) VALUES (%L)', wit + 1), true, true),
    ('closing 2099', $q$INSERT INTO public.daily_inventories(date) VALUES ('2099-01-01')$q$, true, true),
    ('geser tanggal closing ke depan', format($q$UPDATE public.daily_inventories SET date = %L$q$, wit + 1), true, true),
    ('closing hari ini', format('INSERT INTO public.daily_inventories(date) VALUES (%L)', wit), true, false),
    ('closing kemarin', format('INSERT INTO public.daily_inventories(date) VALUES (%L)', wit - 1), true, false),
    ('kunci closing hari ini', $q$UPDATE public.daily_inventories SET status = 'closed'$q$, true, false),
    ('terima 50 dari 5', 'UPDATE public.inter_branch_transfer_items SET qty_received = 50', true, true),
    ('terima NaN', $q$UPDATE public.inter_branch_transfer_items SET qty_received = 'NaN'$q$, true, true),
    ('terima 5,001 dari 5', 'UPDATE public.inter_branch_transfer_items SET qty_received = 5.001', true, true),
    ('terima pas', 'UPDATE public.inter_branch_transfer_items SET qty_received = 5', true, false),
    ('terima kurang', 'UPDATE public.inter_branch_transfer_items SET qty_received = 4.5', true, false),
    ('terima nol', 'UPDATE public.inter_branch_transfer_items SET qty_received = 0', true, false),
    ('kirim baru belum diterima', 'INSERT INTO public.inter_branch_transfer_items(qty_dispatched) VALUES (3)', true, false),
    ('setujui opname tanpa bahan', $q$UPDATE public.stock_opnames SET status = 'APPROVED' WHERE id = 2$q$, true, true),
    ('setujui opname tanpa tanda tangan', $q$UPDATE public.stock_opnames SET status = 'APPROVED' WHERE id = 3$q$, true, true),
    ('buat opname langsung disetujui', $q$INSERT INTO public.stock_opnames VALUES (9, 'APPROVED', 'data:image/png;base64,x')$q$, true, true),
    ('setujui opname lengkap', $q$UPDATE public.stock_opnames SET status = 'APPROVED' WHERE id = 4$q$, true, false),
    ('simpan draf opname kosong', $q$INSERT INTO public.stock_opnames VALUES (9, 'DRAFT', '')$q$, true, false),
    ('ubah data lama yang sudah disetujui', $q$UPDATE public.stock_opnames SET status = 'APPROVED', notes = 'x' WHERE id = 1$q$, true, false),
    ('pemuatan data tanpa login', $q$INSERT INTO public.stock_opnames VALUES (9, 'APPROVED', NULL)$q$, false, false)
  ) AS t(nama, perintah, login, serangan) LOOP
    n := n + 1;
    PERFORM set_config('test.uid', CASE WHEN k.login THEN '00000000-0000-0000-0000-000000000001' ELSE '' END, true);
    BEGIN
      INSERT INTO public.daily_inventories(date) VALUES (wit); -- baris dasar untuk kasus UPDATE
      EXECUTE k.perintah;
      RAISE EXCEPTION 'LOLOS' USING ERRCODE = 'P9999'; -- selalu batalkan supaya kasus tidak saling memengaruhi
    EXCEPTION WHEN SQLSTATE 'P9999' THEN hasil := 'boleh';
      WHEN check_violation THEN hasil := 'tolak';
    END;
    harap := CASE WHEN k.serangan AND current_setting('test.expect') = 'terjaga' THEN 'tolak' ELSE 'boleh' END;
    IF hasil <> harap THEN gagal := gagal + 1; RAISE WARNING 'GAGAL % : harap %, hasil %', k.nama, harap, hasil; END IF;
  END LOOP;
  IF gagal > 0 THEN RAISE EXCEPTION '% dari % kasus gagal', gagal, n; END IF;
  RAISE NOTICE '% kasus lulus (%)', n, current_setting('test.expect');
END $$;
