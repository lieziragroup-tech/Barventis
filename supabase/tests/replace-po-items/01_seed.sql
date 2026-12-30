-- Tambahan di atas harness purchasing-cross-branch: PO penerimaan cabang A dengan dua baris, dan akun Owner.
DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
GRANT USAGE ON SCHEMA public, auth TO anon;
ALTER TABLE public.invoice_items DROP CONSTRAINT IF EXISTS invoice_items_price_positive;
ALTER TABLE public.invoice_items ADD CONSTRAINT invoice_items_price_positive CHECK (unit_price >= 0);
INSERT INTO public.users (id, tenant_id, branch_id, role, is_active) VALUES
  ('a0000000-0000-0000-0000-000000000008', '11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Owner', true);
INSERT INTO public.materials VALUES (5, '11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'bahan A kedua');
INSERT INTO public.invoices (id, tenant_id, branch_id, location, status, workflow_status)
VALUES (20, '11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'RESTO', 'SENT', 'ON_CHECKED');
INSERT INTO public.invoice_items (invoice_id, tenant_id, branch_id, material_id, qty, unit_price) VALUES
  (20, '11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 1, 1, 100),
  (20, '11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 5, 1, 100);
