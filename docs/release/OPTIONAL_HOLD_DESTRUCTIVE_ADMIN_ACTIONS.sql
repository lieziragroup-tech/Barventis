-- Separate local candidate. Install only after review of the indicated release action.
BEGIN;

CREATE OR REPLACE FUNCTION public.delete_branch_cascade_v16(p_tenant_id uuid, p_branch_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF public.internal_actor_role() IS DISTINCT FROM 'owner' OR p_tenant_id IS NULL
     OR p_tenant_id IS DISTINCT FROM public.bv2_auth_tenant_id() THEN
    RAISE EXCEPTION 'Hanya Owner tenant yang dapat menghapus cabang.' USING ERRCODE = '42501';
  END IF;

  RAISE EXCEPTION 'Penghapusan cabang ditahan sampai pemulihan backup dan pembersihan data Oktober terverifikasi.'
    USING ERRCODE = '55000';
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_tenant_reset(
  p_request_id uuid,
  p_approve boolean,
  p_rejection_reason text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_req public.tenant_reset_requests%ROWTYPE;
BEGIN
  IF public.internal_actor_role() IS DISTINCT FROM 'superadmin' THEN
    RAISE EXCEPTION 'Hanya Superadmin yang dapat memproses permintaan reset.' USING ERRCODE = '42501';
  END IF;
  IF p_approve IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Persetujuan reset ditahan sampai pemulihan backup dan pembersihan data Oktober terverifikasi.'
      USING ERRCODE = '55000';
  END IF;

  SELECT * INTO v_req FROM public.tenant_reset_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Permintaan reset tidak ditemukan.' USING ERRCODE = '22023';
  END IF;
  IF v_req.status::text IS DISTINCT FROM 'PENDING' THEN
    RETURN jsonb_build_object('id', p_request_id, 'status', v_req.status);
  END IF;

  UPDATE public.tenant_reset_requests
  SET status = 'REJECTED'::public.reset_request_status,
      approved_by = auth.uid(), approved_at = now(), notes = p_rejection_reason, updated_at = now()
  WHERE id = p_request_id;

  INSERT INTO public.audit_logs (tenant_id, user_id, action, description, target_entity, target_id)
  VALUES (v_req.tenant_id, auth.uid(), 'TENANT_RESET_REJECTED', 'Permintaan reset ditolak.',
    'tenant_reset_requests', p_request_id::text);

  RETURN jsonb_build_object('id', p_request_id, 'status', 'REJECTED');
END;
$$;

REVOKE ALL ON FUNCTION public.delete_branch_cascade_v16(uuid, uuid), public.approve_tenant_reset(uuid, boolean, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_branch_cascade_v16(uuid, uuid), public.approve_tenant_reset(uuid, boolean, text)
  TO authenticated;

-- Keep branch reads, creation, and edits available while branch deletion is on hold.
REVOKE DELETE, TRUNCATE ON TABLE public.branches FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
