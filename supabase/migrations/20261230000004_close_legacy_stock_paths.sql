-- D5 susulan: jalur ubah stok tanpa kartu yang masih terbuka setelah 20261230000002 dan 20261230000003.
-- 1) Empat fungsi sinkronisasi POS lama (SECURITY DEFINER, hanya memeriksa perusahaan, tidak dipanggil aplikasi)
--    tidak bisa lagi dipanggil dari aplikasi atau API. bulk_pos_sync bisa menyetel stok ke angka apa pun dan
--    sync_pos_batch_atomic bisa menaikkan stok dengan potongan negatif; dua lainnya saat ini selalu gagal.
-- 2) Stok materials tidak boleh NaN, dari jalur mana pun (atomic_deduct_fefo meneruskan angka NaN dari klien).
-- Rollback: supabase/rollback/20261230000004_rollback_close_legacy_stock_paths.sql
--
-- Diterapkan ke database live 30 Des 2026 sebagai 20261230060949 close_legacy_stock_paths.

-- Keempat fungsi dibuat di luar folder migrasi, jadi dilewati bila tidak ada.
DO $$
DECLARE sig text;
BEGIN
  FOREACH sig IN ARRAY ARRAY[
    'public.bulk_pos_sync(uuid,uuid,jsonb,jsonb,date,date)',
    'public.sync_pos_batch_atomic(uuid,uuid,jsonb,jsonb,jsonb)',
    'public.process_pos_sync_atomic(uuid,jsonb,uuid,character varying)',
    'public.batch_deduct_stock_atomic(jsonb)'
  ] LOOP
    IF to_regprocedure(sig) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', sig);
    END IF;
  END LOOP;
END $$;

-- NOT VALID: baris lama tidak diperiksa ulang (di live tidak ada yang NaN saat dicek 30 Des 2026).
ALTER TABLE public.materials DROP CONSTRAINT IF EXISTS materials_stock_not_nan;
ALTER TABLE public.materials ADD CONSTRAINT materials_stock_not_nan
  CHECK (qty_resto <> 'NaN'::numeric AND qty_central <> 'NaN'::numeric) NOT VALID;
