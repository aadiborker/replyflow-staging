-- Inbox list IDs with server-side filters (search, has-reply, date,
-- broadcast, template). Keeps the UI chip row short; heavy filtering
-- runs in one indexed query instead of nested PostgREST embeds.

CREATE OR REPLACE FUNCTION public.list_inbox_conversation_ids(
  p_account_id uuid,
  p_limit int DEFAULT 50,
  p_offset int DEFAULT 0,
  p_search text DEFAULT NULL,
  p_has_reply boolean DEFAULT NULL,
  p_since timestamptz DEFAULT NULL,
  p_broadcast_id uuid DEFAULT NULL,
  p_template_name text DEFAULT NULL,
  p_tag_ids uuid[] DEFAULT NULL,
  p_company text DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_unread_only boolean DEFAULT NULL
)
RETURNS TABLE (conversation_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
SET statement_timeout = '30s'
AS $$
  SELECT c.id AS conversation_id
  FROM conversations c
  WHERE c.account_id = p_account_id
    AND public.is_account_member(p_account_id)
    AND (p_since IS NULL OR c.last_message_at >= p_since)
    AND (p_status IS NULL OR c.status = p_status)
    AND (p_unread_only IS DISTINCT FROM TRUE OR c.unread_count > 0)
    AND (
      p_search IS NULL
      OR btrim(p_search) = ''
      OR EXISTS (
        SELECT 1
        FROM contacts ct
        WHERE ct.id = c.contact_id
          AND (
            ct.name ILIKE '%' || btrim(p_search) || '%'
            OR ct.phone ILIKE '%' || btrim(p_search) || '%'
          )
      )
    )
    AND (
      p_has_reply IS DISTINCT FROM TRUE
      OR EXISTS (
        SELECT 1
        FROM messages m
        WHERE m.conversation_id = c.id
          AND m.sender_type = 'customer'
      )
    )
    AND (
      p_template_name IS NULL
      OR EXISTS (
        SELECT 1
        FROM messages m
        WHERE m.conversation_id = c.id
          AND m.content_type = 'template'
          AND m.template_name = p_template_name
      )
    )
    AND (
      p_broadcast_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM broadcast_recipients br
        JOIN messages m ON m.message_id = br.whatsapp_message_id
        WHERE br.broadcast_id = p_broadcast_id
          AND m.conversation_id = c.id
          AND br.whatsapp_message_id IS NOT NULL
      )
    )
    AND (
      p_tag_ids IS NULL
      OR cardinality(p_tag_ids) = 0
      OR EXISTS (
        SELECT 1
        FROM contact_tags ctg
        WHERE ctg.contact_id = c.contact_id
          AND ctg.tag_id = ANY (p_tag_ids)
      )
    )
    AND (
      p_company IS NULL
      OR EXISTS (
        SELECT 1
        FROM contacts ct
        WHERE ct.id = c.contact_id
          AND btrim(ct.company) = btrim(p_company)
      )
    )
  ORDER BY c.last_message_at DESC NULLS LAST, c.id
  LIMIT GREATEST(p_limit, 0)
  OFFSET GREATEST(p_offset, 0);
$$;

ALTER FUNCTION public.list_inbox_conversation_ids(
  uuid, int, int, text, boolean, timestamptz, uuid, text, uuid[], text, text, boolean
) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.list_inbox_conversation_ids(
  uuid, int, int, text, boolean, timestamptz, uuid, text, uuid[], text, text, boolean
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_inbox_conversation_ids(
  uuid, int, int, text, boolean, timestamptz, uuid, text, uuid[], text, text, boolean
) TO authenticated;
