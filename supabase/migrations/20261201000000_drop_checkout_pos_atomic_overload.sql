-- Barventis v6.0 — Fix PGRST203 RPC Overloading on public.checkout_pos_atomic
-- Drops the legacy varchar-typed overload so PostgREST resolves the canonical text-typed RPC cleanly.
DROP FUNCTION IF EXISTS public.checkout_pos_atomic(
  uuid,
  uuid,
  character varying,
  numeric,
  character varying,
  jsonb,
  jsonb,
  jsonb
);
