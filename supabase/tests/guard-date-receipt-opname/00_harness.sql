-- Tabel seperlunya dengan tipe kolom seperti di database live.
DO $$ BEGIN CREATE ROLE anon; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE ROLE authenticated; EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TYPE public.opname_status AS ENUM ('DRAFT','COUNTING','APPROVED');
CREATE TABLE public.daily_inventories (id bigserial PRIMARY KEY, date date NOT NULL, status varchar);
CREATE TABLE public.inter_branch_transfer_items (id bigserial PRIMARY KEY, qty_dispatched numeric, qty_received numeric);
CREATE TABLE public.stock_opnames (id bigint PRIMARY KEY, status public.opname_status, signature_svg text, notes text);
CREATE TABLE public.stock_opname_items (id bigserial PRIMARY KEY, opname_id bigint REFERENCES public.stock_opnames);
-- Data lama: disetujui tanpa tanda tangan dan tanpa bahan.
INSERT INTO public.stock_opnames VALUES (1, 'APPROVED', NULL), (2, 'DRAFT', 'data:image/png;base64,x'), (3, 'DRAFT', ' '), (4, 'DRAFT', 'data:image/png;base64,x');
INSERT INTO public.stock_opname_items (opname_id) VALUES (3), (4);
INSERT INTO public.inter_branch_transfer_items (qty_dispatched) VALUES (5);
