-- Perusahaan A (Owner, staf Bar) dan B (Owner), serta satu Super Admin tanpa perusahaan.
INSERT INTO public.users (id, tenant_id, branch_id, role) VALUES
  ('a0000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'a1111111-0000-0000-0000-000000000000', 'Admin / Owner'),
  ('a0000000-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000000', 'a1111111-0000-0000-0000-000000000000', 'Bar'),
  ('b0000000-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000000', 'b1111111-0000-0000-0000-000000000000', 'Admin / Owner'),
  ('c0000000-0000-0000-0000-000000000001', NULL, NULL, 'Super Admin');
INSERT INTO public.materials (id, tenant_id, branch_id, name, qty_resto) VALUES
  (1, 'aaaaaaaa-0000-0000-0000-000000000000', 'a1111111-0000-0000-0000-000000000000', 'Gin A', 100),
  (2, 'bbbbbbbb-0000-0000-0000-000000000000', 'b1111111-0000-0000-0000-000000000000', 'Gin B', 100);
INSERT INTO public.material_batches (id, tenant_id, branch_id, material_id, status, expired_date, qty_resto) VALUES
  (1, 'aaaaaaaa-0000-0000-0000-000000000000', 'a1111111-0000-0000-0000-000000000000', 1, 'ACTIVE', '2027-01-01', 100);
