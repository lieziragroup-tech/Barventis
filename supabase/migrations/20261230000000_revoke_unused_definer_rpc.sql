-- 30 Des 2026 - D2 dan D4: cabut hak panggil empat fungsi SECURITY DEFINER yang tidak dipakai aplikasi.
--
-- register_new_tenant_with_profile (D2): pengguna yang login dapat mengirim nama perusahaan yang sudah ada,
--   lalu dipindahkan ke perusahaan itu sebagai Admin / Owner. Pendaftaran di aplikasi lewat auth.signUp
--   dengan token undangan, bukan lewat fungsi ini. Catatan di 20261221000003 yang menyebutnya
--   "alur pendaftaran" sudah usang.
-- approve_stock_opname (D4): tidak memeriksa pemilik opname.
-- atomic_record_purchase, atomic_record_olah_bahan: versi lama tanpa pemakai.
--
-- Diperiksa 30 Des 2026: tidak ada pemanggil di src, server.ts, fungsi lain, trigger, policy, atau view.
-- Cabang lama origin/second-branch (Okt 2026) masih memanggil register_new_tenant_with_profile dan
-- atomic_record_purchase; dua panggilan itu akan ditolak di deploy cabang tersebut.
--
-- Tidak menghapus fungsi dan tidak mengubah data. service_role tetap bisa memanggil.
-- Rollback: supabase/rollback/20261230000000_rollback_revoke_unused_definer_rpc.sql
-- Uji: supabase/tests/revoke-unused-definer-rpc/run.sh
-- Diterapkan ke database live 2026-12-30, tercatat sebagai 20261230034056 revoke_unused_definer_rpc.

BEGIN;

DO $revoke$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND p.proname = ANY (ARRAY[
        'approve_stock_opname',
        'atomic_record_olah_bahan',
        'atomic_record_purchase',
        'register_new_tenant_with_profile'
      ])
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
  END LOOP;
END
$revoke$;

COMMIT;
