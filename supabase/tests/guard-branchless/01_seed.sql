CREATE TRIGGER trg_bv2_enforce_branch_integrity BEFORE INSERT OR UPDATE ON public.materials FOR EACH ROW EXECUTE FUNCTION public.bv2_enforce_branch_integrity();
CREATE TRIGGER trg_bv2_enforce_branch_integrity BEFORE INSERT OR UPDATE ON public.transactions FOR EACH ROW EXECUTE FUNCTION public.bv2_enforce_branch_integrity();

-- Cabang A = aaaaaaaa-1111-..., cabang B = aaaaaaaa-2222-...
INSERT INTO public.users (id, branch_id, role, is_active) VALUES
  ('a0000000-0000-0000-0000-000000000001', NULL, 'Owner', true),
  ('a0000000-0000-0000-0000-000000000002', 'aaaaaaaa-1111-0000-0000-000000000000', 'Bar', true),
  ('a0000000-0000-0000-0000-000000000003', NULL, 'Bar', true),
  ('a0000000-0000-0000-0000-000000000004', NULL, 'Purchasing', true),
  ('a0000000-0000-0000-0000-000000000005', 'aaaaaaaa-1111-0000-0000-000000000000', 'Bar', false),
  ('c0000000-0000-0000-0000-000000000001', NULL, 'Superadmin', true);
INSERT INTO public.materials (id, branch_id, qty_resto) VALUES
  (1, 'aaaaaaaa-1111-0000-0000-000000000000', 100),
  (2, 'aaaaaaaa-2222-0000-0000-000000000000', 100),
  (3, NULL, 100);
