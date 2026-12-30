-- D21: dua fungsi stok ber-hak penuh yang tidak dipanggil aplikasi tidak bisa lagi dipanggil dari aplikasi atau API.
-- atomic_split_material_zero_waste_v18 (pecah bahan lama) menambah stok hasil tanpa batas dan tanpa kartu stok.
-- Layar Split Bahan memakai record_olah_bahan_atomic_v18, yang menulis kartu keluar dan masuk.
-- atomic_deduct_fefo memotong stok tanpa kartu stok; pembantunya di api.js tidak dipanggil siapa pun.
-- Rollback: supabase/rollback/20261230000005_rollback_close_unused_stock_rpcs.sql
-- Diterapkan ke database live 30 Des 2026 sebagai 20261230062456 close_unused_stock_rpcs.

DO $$
DECLARE sig text;
BEGIN
  FOREACH sig IN ARRAY ARRAY[
    'public.atomic_split_material_zero_waste_v18(uuid,uuid,bigint,numeric,jsonb,text,text)',
    'public.atomic_deduct_fefo(uuid,bigint,numeric,text)'
  ] LOOP
    IF to_regprocedure(sig) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', sig);
    END IF;
  END LOOP;
END $$;
