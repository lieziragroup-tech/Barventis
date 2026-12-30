-- Tenant 1: cabang A (rumah Purchasing) dan cabang B. Tenant 2: cabang C.
INSERT INTO public.users (id, tenant_id, branch_id, role, is_active) VALUES
  ('a0000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Purchasing', true),
  ('a0000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', NULL, 'Purchasing', true),
  ('a0000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Purchasing', false),
  ('a0000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Bar', true),
  ('a0000000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Head Bar', true),
  ('a0000000-0000-0000-0000-000000000006', '11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Central', true),
  ('a0000000-0000-0000-0000-000000000007', '22222222-2222-2222-2222-222222222222', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'Purchasing', true);
INSERT INTO public.materials VALUES
  (1, '11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'bahan A'),
  (2, '11111111-1111-1111-1111-111111111111', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'bahan B'),
  (3, '22222222-2222-2222-2222-222222222222', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'bahan C'),
  (4, '11111111-1111-1111-1111-111111111111', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'bahan B kedua');
INSERT INTO public.suppliers (id, tenant_id, branch_id, name) VALUES
  (1, '11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'sup A'),
  (2, '11111111-1111-1111-1111-111111111111', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'sup B'),
  (3, '22222222-2222-2222-2222-222222222222', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'sup C');
INSERT INTO public.invoices (id, tenant_id, branch_id, location, status, workflow_status)
SELECT v.id, v.t::uuid, v.b::uuid, v.loc, v.st, v.wf FROM (VALUES
  (1, '11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'CENTRAL', 'DRAFT', 'REQUESTED'),
  (2, '11111111-1111-1111-1111-111111111111', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'RESTO', 'DRAFT', 'REQUESTED'),
  (3, '11111111-1111-1111-1111-111111111111', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'RESTO', 'RECEIVED', 'ACCEPTED'),
  (4, '11111111-1111-1111-1111-111111111111', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'RESTO', 'CANCELLED', 'REQUESTED'),
  (5, '11111111-1111-1111-1111-111111111111', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'RESTO', 'SENT', 'ON_CHECKED'),
  (6, '11111111-1111-1111-1111-111111111111', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'RESTO', 'SENT', 'CLOSED_REJECTED'),
  (7, '22222222-2222-2222-2222-222222222222', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'RESTO', 'DRAFT', 'REQUESTED'),
  (8, '11111111-1111-1111-1111-111111111111', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'RESTO', 'SENT', 'VALIDATION_SUPPLIER'),
  (9, '11111111-1111-1111-1111-111111111111', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'CENTRAL', 'DRAFT', 'REQUESTED'),
  (10, '11111111-1111-1111-1111-111111111111', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'RESTO', 'SENT', 'REQUESTED')
) AS v(id, t, b, loc, st, wf);
INSERT INTO public.invoice_items (invoice_id, tenant_id, branch_id, material_id, qty, unit_price)
SELECT h.id, h.tenant_id, h.branch_id, CASE h.branch_id::text WHEN 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' THEN 1 WHEN 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' THEN 2 ELSE 3 END, 1, 100 FROM public.invoices h;
