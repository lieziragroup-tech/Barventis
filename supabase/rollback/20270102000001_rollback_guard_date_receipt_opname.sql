-- Membatalkan 20270102000001. Tidak ada data atau fungsi lama yang perlu dipulihkan.
DROP TRIGGER IF EXISTS bv2_guard_daily_inventory_date_trg ON public.daily_inventories;
DROP TRIGGER IF EXISTS bv2_guard_received_qty_trg ON public.inter_branch_transfer_items;
DROP TRIGGER IF EXISTS bv2_guard_opname_approval_trg ON public.stock_opnames;
DROP FUNCTION IF EXISTS public.bv2_guard_daily_inventory_date();
DROP FUNCTION IF EXISTS public.bv2_guard_received_qty();
DROP FUNCTION IF EXISTS public.bv2_guard_opname_approval();
