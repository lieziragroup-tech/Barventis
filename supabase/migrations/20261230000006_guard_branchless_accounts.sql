-- Penjaga cabang juga menolak akun non-admin tanpa cabang aktif, sama seperti bv2_assert_branch_access.
-- Sebelumnya akun seperti itu (termasuk akun nonaktif dan akun tanpa profil) dilewatkan, sehingga lewat fungsi
-- ber-hak penuh bisa mengubah data cabang mana pun. Admin/Owner, Superadmin, dan proses tanpa identitas tidak berubah.
-- Akun operasional yang belum punya cabang perlu diberi cabang lewat Kelola Akun sebelum bisa menulis lagi.
-- Rollback: supabase/rollback/20261230000006_rollback_guard_branchless_accounts.sql
-- Diterapkan ke database live 30 Des 2026 sebagai 20261230064129 guard_branchless_accounts.

CREATE OR REPLACE FUNCTION public.bv2_enforce_branch_integrity()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_parent_branch uuid;
  v_auth_branch uuid;
BEGIN
  IF NEW.branch_id IS NULL THEN
    IF TG_TABLE_NAME = 'recipe_ingredients' THEN
      SELECT r.branch_id INTO v_parent_branch FROM public.recipes r WHERE r.id = NEW.recipe_id;
    ELSIF TG_TABLE_NAME = 'daily_inventory_items' THEN
      SELECT di.branch_id INTO v_parent_branch FROM public.daily_inventories di WHERE di.id = NEW.inventory_id;
    ELSIF TG_TABLE_NAME = 'stock_opname_items' THEN
      SELECT so.branch_id INTO v_parent_branch FROM public.stock_opnames so WHERE so.id = NEW.opname_id;
    ELSIF TG_TABLE_NAME IN ('transactions', 'waste_logs', 'material_batches', 'stock_adjustments', 'material_location_costs', 'material_open_lot_state', 'material_lot_movements_v4', 'unit_conversions') THEN
      IF NEW.material_id IS NOT NULL THEN
        SELECT m.branch_id INTO v_parent_branch FROM public.materials m WHERE m.id = NEW.material_id;
      END IF;
    END IF;
    NEW.branch_id := COALESCE(v_parent_branch, public.bv2_auth_branch_id());
  END IF;

  IF auth.uid() IS NOT NULL AND NOT public.bv2_is_admin() AND NOT public.bv2_is_superadmin() THEN
    v_auth_branch := public.bv2_auth_branch_id();
    IF v_auth_branch IS NULL THEN
      RAISE EXCEPTION 'Akses cabang ditolak: pengguna non-admin wajib memiliki branch_id aktif.'
        USING ERRCODE = '42501';
    END IF;
    IF NEW.branch_id IS DISTINCT FROM v_auth_branch THEN
      RAISE EXCEPTION 'Akses cabang ditolak: non-admin tidak diizinkan mengubah data cabang lain.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;
