-- Skenario PL-12 (opsi D): jejak perubahan saklar penegakan di plan_setting_changes (migrasi 20261227000110).
-- Dijalankan sesudah skenario 01..03 (yang juga lulus terhadap versi baru set_plan_setting_v1). Super Admin ...99, Owner t1 ...01.

-- J. Skema, hak akses, dan RLS ----------------------------------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM testh.expect('J1a RLS aktif; tabel tanpa kolom tenant_id (jalur hapus tenant tidak menyentuhnya)',
    (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.plan_setting_changes'::regclass)
    AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'plan_setting_changes' AND column_name = 'tenant_id'));
  PERFORM testh.expect('J1b authenticated hanya SELECT; anon dan PUBLIC tanpa hak apa pun',
    has_table_privilege('authenticated', 'public.plan_setting_changes', 'SELECT')
    AND NOT has_table_privilege('authenticated', 'public.plan_setting_changes', 'INSERT')
    AND NOT has_table_privilege('authenticated', 'public.plan_setting_changes', 'UPDATE')
    AND NOT has_table_privilege('authenticated', 'public.plan_setting_changes', 'DELETE')
    AND NOT has_table_privilege('authenticated', 'public.plan_setting_changes', 'TRUNCATE')
    AND NOT has_table_privilege('anon', 'public.plan_setting_changes', 'SELECT')
    AND NOT has_table_privilege('anon', 'public.plan_setting_changes', 'INSERT')
    AND NOT EXISTS (SELECT 1 FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
                    WHERE c.oid = 'public.plan_setting_changes'::regclass AND a.grantee = 0));
  PERFORM testh.expect('J1c fungsi pelindung tidak dapat dieksekusi anon dan authenticated',
    NOT has_function_privilege('anon', 'public.bv2_plan_setting_changes_guard()', 'EXECUTE')
    AND NOT has_function_privilege('authenticated', 'public.bv2_plan_setting_changes_guard()', 'EXECUTE'));
END $$;

-- K. Jejak per panggilan -------------------------------------------------------------------------------------------------------------
DO $$
DECLARE
  sa constant uuid := 'bbbbbbbb-0000-0000-0000-000000000099';
  n0 bigint; na bigint; r jsonb; v text; rec record;
BEGIN
  n0 := (SELECT count(*) FROM public.plan_setting_changes);
  na := testh.audit_n();
  PERFORM testh.expect('K0 skenario sebelumnya (F) sudah meninggalkan jejak, dan jejak berurutan dengan penyetelan terakhir',
    n0 >= 2 AND (SELECT new_value FROM public.plan_setting_changes ORDER BY changed_at DESC LIMIT 1) = (SELECT value FROM public.plan_settings WHERE key = 'enforcement_enabled'));

  r := testh.rpc($q$public.set_plan_setting_v1('enforcement_enabled','true'::jsonb)$q$);
  SELECT * INTO rec FROM public.plan_setting_changes ORDER BY changed_at DESC LIMIT 1;
  PERFORM testh.expect('K1a satu baris baru per panggilan', (SELECT count(*) FROM public.plan_setting_changes) = n0 + 1);
  PERFORM testh.expect('K1b isi: kunci, nilai lama false, nilai baru true, pelaku Super Admin, waktu baru',
    rec.key = 'enforcement_enabled' AND rec.old_value = 'false'::jsonb AND rec.new_value = 'true'::jsonb
    AND rec.changed_by = sa AND rec.changed_at > now() - interval '1 minute');
  PERFORM testh.expect('K1c hasil RPC tetap berbentuk lama (tanpa kolom tambahan)',
    r = '{"key":"enforcement_enabled","old_value":false,"new_value":true}'::jsonb);
  PERFORM testh.expect('K1d jejak cocok dengan plan_settings (pelaku dan nilai)',
    (SELECT value = rec.new_value AND updated_by = rec.changed_by FROM public.plan_settings WHERE key = 'enforcement_enabled'));

  r := testh.rpc($q$public.set_plan_setting_v1('enforcement_enabled','false'::jsonb)$q$);
  SELECT * INTO rec FROM public.plan_setting_changes ORDER BY changed_at DESC LIMIT 1;
  PERFORM testh.expect('K2 dimatikan kembali: baris kedua, true menjadi false',
    (SELECT count(*) FROM public.plan_setting_changes) = n0 + 2 AND rec.old_value = 'true'::jsonb AND rec.new_value = 'false'::jsonb);

  r := testh.rpc($q$public.set_plan_setting_v1('enforcement_enabled','false'::jsonb)$q$);
  SELECT * INTO rec FROM public.plan_setting_changes ORDER BY changed_at DESC LIMIT 1;
  PERFORM testh.expect('K3 panggilan tanpa perubahan nilai tetap tercatat (old = new = false)',
    (SELECT count(*) FROM public.plan_setting_changes) = n0 + 3 AND rec.old_value = 'false'::jsonb AND rec.new_value = 'false'::jsonb);

  PERFORM testh.expect('K4 saklar tidak menulis audit_logs (PL-12 tetap berlaku: jejaknya di tabel tersendiri)', testh.audit_n() = na);

  -- Penolakan tidak meninggalkan jejak.
  v := (SELECT md5(string_agg(c::text, '|' ORDER BY id)) FROM public.plan_setting_changes c);
  PERFORM testh.expect('K5a Owner tenant ditolak 42501', testh.call_as('authenticated', 'bbbbbbbb-0000-0000-0000-000000000001', $q$public.set_plan_setting_v1('enforcement_enabled','true'::jsonb)$q$) = 'ERR:42501');
  PERFORM testh.expect('K5b tanpa sesi ditolak 42501', testh.call_as('authenticated', NULL, $q$public.set_plan_setting_v1('enforcement_enabled','true'::jsonb)$q$) = 'ERR:42501');
  PERFORM testh.expect('K5c anon ditolak 42501', testh.call_as('anon', NULL, $q$public.set_plan_setting_v1('enforcement_enabled','true'::jsonb)$q$) = 'ERR:42501');
  PERFORM testh.expect('K5d kunci tak dikenal 22023', testh.sa_err($q$public.set_plan_setting_v1('lainnya','true'::jsonb)$q$) = 'ERR:22023');
  PERFORM testh.expect('K5e nilai bukan boolean 22023', testh.sa_err($q$public.set_plan_setting_v1('enforcement_enabled','"true"'::jsonb)$q$) = 'ERR:22023');
  PERFORM testh.expect('K5f nilai NULL 22023', testh.sa_err($q$public.set_plan_setting_v1('enforcement_enabled',NULL)$q$) = 'ERR:22023');
  PERFORM testh.expect('K5g penolakan tidak menambah atau mengubah satu baris jejak pun',
    v = (SELECT md5(string_agg(c::text, '|' ORDER BY id)) FROM public.plan_setting_changes c)
    AND (SELECT count(*) FROM public.plan_setting_changes) = n0 + 3);
END $$;

-- L. Append-only dan akses baca ------------------------------------------------------------------------------------------------------
DO $$
DECLARE
  sa constant uuid := 'bbbbbbbb-0000-0000-0000-000000000099';
  owner1 constant uuid := 'bbbbbbbb-0000-0000-0000-000000000001';
  n bigint := (SELECT count(*) FROM public.plan_setting_changes);
  v text := (SELECT md5(string_agg(c::text, '|' ORDER BY id)) FROM public.plan_setting_changes c);
BEGIN
  PERFORM testh.expect('L1 UPDATE dan DELETE ditolak 42501 bahkan untuk pemilik tabel (postgres)',
    testh.run_as('postgres', NULL, $q$UPDATE public.plan_setting_changes SET new_value = 'true'::jsonb$q$) = 'ERR:42501'
    AND testh.run_as('postgres', NULL, $q$DELETE FROM public.plan_setting_changes$q$) = 'ERR:42501');
  PERFORM testh.expect('L2 TRUNCATE ditolak 42501 bahkan untuk pemilik tabel',
    testh.run_as('postgres', NULL, $q$TRUNCATE public.plan_setting_changes$q$) = 'ERR:42501');
  PERFORM testh.expect('L3 Super Admin pun tidak dapat menulis langsung (INSERT, UPDATE, DELETE ditolak 42501)',
    testh.run_as('authenticated', sa, $q$INSERT INTO public.plan_setting_changes (key, new_value, changed_by) VALUES ('enforcement_enabled', 'true'::jsonb, 'bbbbbbbb-0000-0000-0000-000000000099')$q$) = 'ERR:42501'
    AND testh.run_as('authenticated', sa, $q$UPDATE public.plan_setting_changes SET new_value = 'true'::jsonb$q$) = 'ERR:42501'
    AND testh.run_as('authenticated', sa, $q$DELETE FROM public.plan_setting_changes$q$) = 'ERR:42501');
  PERFORM testh.expect('L4 kolom changed_by wajib terisi (NOT NULL 23502)',
    testh.run_as('postgres', NULL, $q$INSERT INTO public.plan_setting_changes (key, new_value, changed_by) VALUES ('enforcement_enabled', 'true'::jsonb, NULL)$q$) = 'ERR:23502');
  PERFORM testh.expect('L5 upaya penulisan tidak mengubah jejak sedikit pun',
    n = (SELECT count(*) FROM public.plan_setting_changes) AND v = (SELECT md5(string_agg(c::text, '|' ORDER BY id)) FROM public.plan_setting_changes c));
  PERFORM testh.expect('L6 Super Admin membaca seluruh jejak', testh.call_as('authenticated', sa, '(SELECT count(*) FROM public.plan_setting_changes)') = n::text);
  PERFORM testh.expect('L7 Owner tenant tidak melihat satu baris pun (RLS)', testh.call_as('authenticated', owner1, '(SELECT count(*) FROM public.plan_setting_changes)') = '0');
  PERFORM testh.expect('L8 anon ditolak 42501 saat membaca', testh.call_as('anon', NULL, '(SELECT count(*) FROM public.plan_setting_changes)') = 'ERR:42501');
END $$;
