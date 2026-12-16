BEGIN;

-- Closing references an inventory detail. Waste and production reference their own ledger rows.
ALTER TABLE public.material_lot_movements_v4
  ALTER COLUMN daily_inventory_item_id DROP NOT NULL,
  ADD CONSTRAINT material_lot_movements_v4_posting_reference
    CHECK (daily_inventory_item_id IS NOT NULL OR source_transaction_id IS NOT NULL);

COMMIT;
