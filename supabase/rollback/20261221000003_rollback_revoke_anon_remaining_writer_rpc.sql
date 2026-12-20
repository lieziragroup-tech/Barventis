-- Rollback untuk 20261221000003_revoke_anon_remaining_writer_rpc.sql.
-- Peringatan: membuka kembali EXECUTE untuk PUBLIC/anon pada RPC penulis tanpa login (S-1b).

BEGIN;

DO $rollback$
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
        'atomic_cancel_purchase_v3',
        'atomic_record_production_run_v3',
        'atomic_record_purchase_location_wac',
        'atomic_record_waste_v2',
        'atomic_save_daily_inventory_v3',
        'atomic_save_daily_inventory_v4',
        'atomic_save_production_recipe_v3',
        'atomic_transfer_stock_location_wac',
        'deduct_stock_atomic',
        'reopen_daily_inventory_session_v3',
        'save_daily_inventory_broken_counts_v7',
        'save_daily_inventory_manual_in_v5',
        'save_daily_inventory_manual_in_v6',
        'sync_central_opname_unlisted_to_resto_v9',
        'daily_inventory_opening_v4',
        'generate_invoice_number',
        'legacy_material_stock_unit_cost_v3'
      ])
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO PUBLIC, anon, authenticated', r.sig);
  END LOOP;
END
$rollback$;

COMMIT;
