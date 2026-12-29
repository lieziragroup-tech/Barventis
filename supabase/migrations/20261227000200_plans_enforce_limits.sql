-- TP-3: penegakan batas dan fitur paket di server (trigger), di balik saklar plan_settings.enforcement_enabled.
-- Aditif: satu indeks, empat fungsi internal, tujuh trigger. Tidak mengubah, menghapus, atau menolak data yang ada.
-- Saklar bernilai false saat migrasi ini dipasang, jadi semua fungsi di bawah langsung kembali tanpa memeriksa apa pun
-- sampai Super Admin menyalakannya lewat set_plan_setting_v1 (dan mematikannya kembali seketika dengan panggilan yang sama).
-- Kontrak error: SQLSTATE 53400 (configuration_limit_exceeded) dengan pesan
--   PLAN_LIMIT|<sumber>|<batas paket>|<pemakaian saat ini>, PLAN_FEATURE|<fitur>, atau PLAN_SUSPENDED.
-- Rollback: supabase/rollback/20261227000200_rollback_plans_enforce_limits.sql

-- 1. Indeks untuk hitungan order kasir hari ini --------------------------------------------------------------------------------
-- pos_orders hanya punya indeks (tenant_id) dan (tenant_id, branch_id): hitungan per INSERT akan membaca seluruh riwayat tenant.
-- Dengan (tenant_id, created_at) hitungan hanya menyentuh order hari WIB ini. Tabel berisi 0 baris di hosted saat ini.
CREATE INDEX IF NOT EXISTS pos_orders_tenant_created_idx ON public.pos_orders (tenant_id, created_at);

-- 2. Penegak batas numerik -------------------------------------------------------------------------------------------------------
-- p_name diisi untuk bahan dan resep: bila sudah ada baris aktif dengan nama yang sama (huruf besar dan spasi tepi diabaikan) di
-- tenant itu, baris baru tidak menambah pemakaian dan lolos. Pencarian ini baru berjalan setelah batas numerik diketahui ada,
-- jadi tenant tanpa batas (NULL) tidak membayar biaya per baris. Status SUSPENDED selalu didahulukan dan tidak ikut dilewati.
-- Order kasir ditolak bila hitungan hari WIB ini >= floor(batas x (100 + buffer) / 100); sesi serentak diserialkan per tenant.
CREATE OR REPLACE FUNCTION public.bv2_assert_plan_limit(p_tenant uuid, p_resource text, p_name text DEFAULT NULL)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_limits jsonb;
  v_key text;
  v_limit bigint;
  v_cap bigint;
  v_used bigint;
BEGIN
  IF p_tenant IS NULL OR NOT public.bv2_plan_enforcement_enabled() THEN
    RETURN;
  END IF;
  v_key := CASE p_resource
    WHEN 'branches' THEN 'max_branches'
    WHEN 'users' THEN 'max_active_users'
    WHEN 'recipes' THEN 'max_recipes'
    WHEN 'materials' THEN 'max_materials'
    WHEN 'pos_orders' THEN 'max_pos_orders_per_day'
  END;
  IF v_key IS NULL THEN
    RAISE EXCEPTION 'Sumber batas tidak dikenal: %', p_resource USING ERRCODE = '22023';
  END IF;
  IF public.bv2_tenant_effective_state(p_tenant) = 'SUSPENDED' THEN
    RAISE EXCEPTION 'PLAN_SUSPENDED' USING ERRCODE = '53400';
  END IF;

  v_limits := public.bv2_tenant_limits(p_tenant);
  IF jsonb_typeof(v_limits -> v_key) IS DISTINCT FROM 'number' THEN
    RETURN;
  END IF;
  v_limit := floor((v_limits ->> v_key)::numeric)::bigint;

  IF p_name IS NOT NULL THEN
    IF p_resource = 'materials' AND EXISTS (
      SELECT 1 FROM public.materials m
      WHERE m.tenant_id = p_tenant AND m.is_active IS TRUE AND lower(btrim(m.name)) = lower(btrim(p_name))) THEN
      RETURN;
    ELSIF p_resource = 'recipes' AND EXISTS (
      SELECT 1 FROM public.recipes r
      WHERE r.tenant_id = p_tenant AND r.deleted_at IS NULL AND lower(btrim(r.menu_name)) = lower(btrim(p_name))) THEN
      RETURN;
    END IF;
  END IF;

  IF p_resource = 'pos_orders' THEN
    PERFORM pg_advisory_xact_lock(hashtext('bv2_plan_limit:pos_orders'), hashtext(p_tenant::text));
    v_cap := floor(v_limit::numeric * (100 + COALESCE((v_limits ->> 'pos_soft_buffer_pct')::numeric, 10)) / 100)::bigint;
  ELSE
    v_cap := v_limit;
  END IF;

  v_used := public.bv2_plan_usage(p_tenant, p_resource);
  IF v_used >= v_cap THEN
    RAISE EXCEPTION 'PLAN_LIMIT|%|%|%', p_resource, v_limit, v_used USING ERRCODE = '53400';
  END IF;
END;
$function$;

-- 3. Penegak fitur --------------------------------------------------------------------------------------------------------------
-- Fitur yang tidak bernilai true (termasuk kunci yang hilang) ditolak: gagal tertutup.
CREATE OR REPLACE FUNCTION public.bv2_assert_plan_feature(p_tenant uuid, p_feature text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF p_tenant IS NULL OR NOT public.bv2_plan_enforcement_enabled() THEN
    RETURN;
  END IF;
  IF public.bv2_tenant_effective_state(p_tenant) = 'SUSPENDED' THEN
    RAISE EXCEPTION 'PLAN_SUSPENDED' USING ERRCODE = '53400';
  END IF;
  IF (public.bv2_tenant_limits(p_tenant) -> 'features' ->> p_feature) IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'PLAN_FEATURE|%', p_feature USING ERRCODE = '53400';
  END IF;
END;
$function$;

-- 4. Fungsi trigger batas ------------------------------------------------------------------------------------------------------
-- Hanya baris yang menambah pemakaian yang diperiksa: baris baru yang aktif, atau baris yang berubah dari tidak aktif menjadi aktif.
-- Mengubah kolom lain, menonaktifkan, dan mengedit baris yang sudah aktif tidak pernah ditolak (tenant di atas batas tetap bisa bekerja).
-- SECURITY DEFINER agar pemeriksaan "nama sudah aktif" melihat semua cabang walau RLS membatasi pemanggil.
CREATE OR REPLACE FUNCTION public.bv2_plan_limit_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_res text := TG_ARGV[0];
  v_name text;
BEGIN
  IF NOT public.bv2_plan_enforcement_enabled() THEN
    RETURN NEW;
  END IF;

  IF v_res = 'branches' THEN
    IF NEW.is_active IS NOT TRUE OR (TG_OP = 'UPDATE' AND OLD.is_active IS TRUE) THEN RETURN NEW; END IF;
  ELSIF v_res = 'users' THEN
    IF NEW.tenant_id IS NULL OR NEW.is_active IS NOT TRUE OR (TG_OP = 'UPDATE' AND OLD.is_active IS TRUE) THEN RETURN NEW; END IF;
    -- INSERT ... ON CONFLICT (id) DO UPDATE (jalur redeem undangan): baris yang sudah ada tidak menambah akun baru.
    IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = NEW.id) THEN RETURN NEW; END IF;
  ELSIF v_res = 'recipes' THEN
    IF NEW.deleted_at IS NOT NULL OR (TG_OP = 'UPDATE' AND OLD.deleted_at IS NULL) THEN RETURN NEW; END IF;
    v_name := NEW.menu_name;
  ELSIF v_res = 'materials' THEN
    IF NEW.is_active IS NOT TRUE OR (TG_OP = 'UPDATE' AND OLD.is_active IS TRUE) THEN RETURN NEW; END IF;
    v_name := NEW.name;
  ELSIF v_res <> 'pos_orders' THEN
    RAISE EXCEPTION 'Sumber batas tidak dikenal: %', v_res USING ERRCODE = '22023';
  END IF;

  PERFORM public.bv2_assert_plan_limit(NEW.tenant_id, v_res, v_name);
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.bv2_plan_feature_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.bv2_assert_plan_feature(NEW.tenant_id, TG_ARGV[0]);
  RETURN NEW;
END;
$function$;

-- 5. Trigger --------------------------------------------------------------------------------------------------------------------
-- Nama berawalan bv2_plan_ berjalan lebih dulu daripada trigger lama pada tabel yang sama (urutan abjad), tanpa mengubah trigger lama.
DROP TRIGGER IF EXISTS bv2_plan_limit_branches_trg ON public.branches;
CREATE TRIGGER bv2_plan_limit_branches_trg BEFORE INSERT OR UPDATE OF is_active ON public.branches
  FOR EACH ROW EXECUTE FUNCTION public.bv2_plan_limit_trg('branches');
DROP TRIGGER IF EXISTS bv2_plan_limit_users_trg ON public.users;
CREATE TRIGGER bv2_plan_limit_users_trg BEFORE INSERT OR UPDATE OF is_active ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.bv2_plan_limit_trg('users');
DROP TRIGGER IF EXISTS bv2_plan_limit_recipes_trg ON public.recipes;
CREATE TRIGGER bv2_plan_limit_recipes_trg BEFORE INSERT OR UPDATE OF deleted_at ON public.recipes
  FOR EACH ROW EXECUTE FUNCTION public.bv2_plan_limit_trg('recipes');
DROP TRIGGER IF EXISTS bv2_plan_limit_materials_trg ON public.materials;
CREATE TRIGGER bv2_plan_limit_materials_trg BEFORE INSERT OR UPDATE OF is_active ON public.materials
  FOR EACH ROW EXECUTE FUNCTION public.bv2_plan_limit_trg('materials');
DROP TRIGGER IF EXISTS bv2_plan_limit_pos_orders_trg ON public.pos_orders;
CREATE TRIGGER bv2_plan_limit_pos_orders_trg BEFORE INSERT ON public.pos_orders
  FOR EACH ROW EXECUTE FUNCTION public.bv2_plan_limit_trg('pos_orders');

-- Gerbang fitur. Pembeda "baris ini adalah PO": create_purchase_order_v17 adalah satu-satunya fungsi yang menyisipkan invoices
-- (OBSERVED 29 Des 2026), seluruh 22 baris live punya workflow_status, dan guard_operational_role_write hanya mengizinkan INSERT
-- langsung oleh Head Bar atau Purchasing untuk PO. Maka setiap INSERT pada invoices adalah pembuatan PO.
DROP TRIGGER IF EXISTS bv2_plan_feature_central_ibt_trg ON public.inter_branch_transfers;
CREATE TRIGGER bv2_plan_feature_central_ibt_trg BEFORE INSERT ON public.inter_branch_transfers
  FOR EACH ROW EXECUTE FUNCTION public.bv2_plan_feature_trg('central_ibt');
DROP TRIGGER IF EXISTS bv2_plan_feature_po_flow_trg ON public.invoices;
CREATE TRIGGER bv2_plan_feature_po_flow_trg BEFORE INSERT ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.bv2_plan_feature_trg('po_flow');

-- 6. Hak akses: semua fungsi internal, tidak dapat dipanggil klien. -------------------------------------------------------------
REVOKE ALL ON FUNCTION
  public.bv2_assert_plan_limit(uuid, text, text),
  public.bv2_assert_plan_feature(uuid, text),
  public.bv2_plan_limit_trg(),
  public.bv2_plan_feature_trg()
  FROM PUBLIC, anon, authenticated;
