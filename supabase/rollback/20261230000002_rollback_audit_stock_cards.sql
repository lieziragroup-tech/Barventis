-- Membatalkan 20261230000002. Baris audit yang sudah tercatat tetap ada.
DROP TRIGGER IF EXISTS trg_audit_transactions ON public.transactions;
DROP TRIGGER IF EXISTS bv2_fill_card_actor_trg ON public.transactions;
DROP FUNCTION IF EXISTS public.bv2_fill_card_actor();
