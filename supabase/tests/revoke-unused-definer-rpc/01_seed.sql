-- Dua perusahaan. Perusahaan A sengaja belum punya cabang berkode BSD (syarat D2 berhasil).
INSERT INTO public.tenants (id, name, company_name, status) VALUES
  ('aaaaaaaa-0000-0000-0000-000000000000', 'resto-a', 'Resto A', 'ACTIVE'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'resto-b', 'Resto B', 'ACTIVE');
INSERT INTO public.branches (tenant_id, code, name, is_central, is_active) VALUES
  ('aaaaaaaa-0000-0000-0000-000000000000', 'PUSAT', 'Pusat', true, true),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'PUSAT', 'Pusat', true, true);
INSERT INTO auth.users (id, email) VALUES
  ('a0000000-0000-0000-0000-000000000001', 'owner-a@example.test'),
  ('b0000000-0000-0000-0000-000000000001', 'owner-b@example.test');
INSERT INTO public.users (id, tenant_id, name, email, role)
  SELECT id, CASE WHEN email LIKE 'owner-a%' THEN 'aaaaaaaa-0000-0000-0000-000000000000'::uuid ELSE 'bbbbbbbb-0000-0000-0000-000000000000'::uuid END, email, email, 'Admin / Owner'
  FROM auth.users;
INSERT INTO public.stock_opnames (id, tenant_id, status) VALUES (1, 'aaaaaaaa-0000-0000-0000-000000000000', 'SUBMITTED');
