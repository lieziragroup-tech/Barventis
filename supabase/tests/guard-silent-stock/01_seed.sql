-- Satu perusahaan, satu cabang: Owner, staf Bar, dan Super Admin.
INSERT INTO public.users (id, tenant_id, branch_id, role) VALUES
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', NULL, 'Owner'),
  ('a0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000000', 'Bar'),
  ('c0000000-0000-0000-0000-000000000001', NULL, NULL, 'Superadmin');
INSERT INTO public.materials (id, tenant_id, branch_id, name, qty_resto, qty_central) VALUES
  (1, 'aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000000', 'Susu', 100, 50);
INSERT INTO public.transactions (id, tenant_id, branch_id, material_id, type, qty, created_by) VALUES
  (10, 'aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-1111-0000-0000-000000000000', 1, 'OUT', -5, 'a0000000-0000-0000-0000-000000000002');
ALTER TABLE public.materials ALTER COLUMN id RESTART WITH 1000;
ALTER TABLE public.transactions ALTER COLUMN id RESTART WITH 1000;
