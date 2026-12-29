ALTER TABLE public.broadcasts DROP CONSTRAINT broadcasts_status_check;
ALTER TABLE public.broadcasts ADD CONSTRAINT broadcasts_status_check
  CHECK (status IN ('draft', 'scheduled', 'sending', 'sent', 'failed', 'stopped'));

ALTER TABLE public.broadcasts ADD COLUMN send_run_id uuid;
ALTER TABLE public.broadcast_recipients
  ADD COLUMN send_claimed boolean NOT NULL DEFAULT false,
  ADD COLUMN send_params text[];

-- Lock the parent before claiming a recipient so a stop and a claim have
-- a definite order. An already claimed send may finish after the stop.
CREATE FUNCTION public.claim_broadcast_recipient(
  p_broadcast_id uuid, p_run_id uuid, p_recipient_id uuid,
  p_status text, p_allow_resend boolean
) RETURNS boolean
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  PERFORM 1 FROM broadcast_recipients
  WHERE id = p_recipient_id AND broadcast_id = p_broadcast_id
  FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  PERFORM 1 FROM broadcasts
  WHERE id = p_broadcast_id AND status = 'sending' AND send_run_id = p_run_id
  FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  UPDATE broadcast_recipients SET send_claimed = true
  WHERE id = p_recipient_id AND broadcast_id = p_broadcast_id
    AND status = p_status AND NOT send_claimed
    AND (p_allow_resend OR (whatsapp_message_id IS NULL AND sent_at IS NULL));
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_broadcast_recipient(uuid, uuid, uuid, text, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_broadcast_recipient(uuid, uuid, uuid, text, boolean)
  TO service_role;

-- Keep the original RPC callable and save per-contact template values
-- atomically for API broadcasts so an interrupted run can be retried.
CREATE FUNCTION public.create_broadcast_with_recipients(
  p_account_id uuid, p_user_id uuid, p_name text, p_template_name text,
  p_template_language text, p_total_recipients integer, p_contact_ids uuid[],
  p_send_params jsonb
) RETURNS TABLE(broadcast_id uuid, recipient_id uuid, contact_id uuid)
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  new_broadcast_id uuid;
BEGIN
  INSERT INTO broadcasts (
    account_id, user_id, name, template_name, template_language, status, total_recipients
  )
  VALUES (
    p_account_id, p_user_id, p_name, p_template_name, p_template_language,
    'sending', p_total_recipients
  )
  RETURNING id INTO new_broadcast_id;

  RETURN QUERY
  WITH inserted AS (
    INSERT INTO broadcast_recipients AS recipient (broadcast_id, contact_id, status, send_params)
    SELECT new_broadcast_id, cid, 'pending',
      ARRAY(SELECT jsonb_array_elements_text(p_send_params -> cid::text))
    FROM unnest(p_contact_ids) AS cid
    RETURNING recipient.id, recipient.contact_id
  )
  SELECT new_broadcast_id, inserted.id, inserted.contact_id FROM inserted;
END;
$$;

REVOKE ALL ON FUNCTION public.create_broadcast_with_recipients(uuid, uuid, text, text, text, integer, uuid[], jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_broadcast_with_recipients(uuid, uuid, text, text, text, integer, uuid[], jsonb)
  TO service_role;
