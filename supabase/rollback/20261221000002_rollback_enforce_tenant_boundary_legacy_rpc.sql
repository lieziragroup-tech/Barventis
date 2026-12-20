-- Rollback untuk 20261221000002_enforce_tenant_boundary_legacy_rpc.sql.
-- Mencabut penjaga "bv-guard-s2" dari setiap fungsi yang memuatnya dan memasang ulang fungsinya.
-- Peringatan: setelah rollback, user login tenant mana pun kembali dapat memanggil fungsi-fungsi ini
-- dengan p_tenant_id tenant lain, dan role non-Owner dapat menghapus/menyalin data cabang (S-2).

DO $unguard$
DECLARE
  r record;
  v_def text;
  v_new text;
BEGIN
  FOR r IN
    SELECT p.oid
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.prosecdef
      AND position('bv-guard-s2:begin' IN p.prosrc) > 0
  LOOP
    v_def := pg_get_functiondef(r.oid);
    v_new := regexp_replace(v_def, '[ \t]*-- bv-guard-s2:begin.*?-- bv-guard-s2:end\r?\n', '');
    IF v_new = v_def THEN
      RAISE EXCEPTION 'Penjaga tidak dapat dicabut dari %; rollback dibatalkan.', r.oid::regprocedure;
    END IF;
    EXECUTE v_new;
  END LOOP;
END
$unguard$;

DROP FUNCTION IF EXISTS public.bv_assert_tenant_scope_v21(uuid, boolean);
