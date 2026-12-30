-- Menghapus fungsi dari migrasi 20261230000008. Kembalikan dulu aplikasi ke versi yang tidak memanggilnya.
DROP FUNCTION IF EXISTS public.replace_po_items_v1(bigint, jsonb);
