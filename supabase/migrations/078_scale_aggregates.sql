-- Server-side aggregates for dashboard, template analytics, and broadcast
-- detail charts — avoids hauling unbounded message / recipient rows to the client.

-- A) Failed broadcast recipients grouped by Meta error code (#NNNNN) or 'other'
CREATE OR REPLACE FUNCTION public.summarize_broadcast_error_codes(p_broadcast_id uuid)
RETURNS TABLE (code text, cnt bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
SET statement_timeout = '30s'
AS $$
  SELECT
    COALESCE((regexp_match(br.error_message, '#(\d{5,6})'))[1], 'other') AS code,
    count(*)::bigint AS cnt
  FROM broadcast_recipients br
  JOIN broadcasts b ON b.id = br.broadcast_id
  WHERE br.broadcast_id = p_broadcast_id
    AND br.status = 'failed'
    AND public.is_account_member(b.account_id)
  GROUP BY 1
  ORDER BY cnt DESC;
$$;

ALTER FUNCTION public.summarize_broadcast_error_codes(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.summarize_broadcast_error_codes(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.summarize_broadcast_error_codes(uuid) TO authenticated;

-- B) Quick-reply button taps per broadcast
CREATE OR REPLACE FUNCTION public.summarize_broadcast_button_taps(p_broadcast_id uuid)
RETURNS TABLE (button text, cnt bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
SET statement_timeout = '30s'
AS $$
  SELECT
    trim(br.tapped_button) AS button,
    count(*)::bigint AS cnt
  FROM broadcast_recipients br
  JOIN broadcasts b ON b.id = br.broadcast_id
  WHERE br.broadcast_id = p_broadcast_id
    AND br.tapped_button IS NOT NULL
    AND btrim(br.tapped_button) <> ''
    AND public.is_account_member(b.account_id)
  GROUP BY trim(br.tapped_button)
  ORDER BY cnt DESC;
$$;

ALTER FUNCTION public.summarize_broadcast_button_taps(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.summarize_broadcast_button_taps(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.summarize_broadcast_button_taps(uuid) TO authenticated;

-- C) Daily inbound/outbound message counts for dashboard chart (IST day buckets)
CREATE OR REPLACE FUNCTION public.dashboard_message_series(
  p_account_id uuid,
  p_days int DEFAULT 30
)
RETURNS TABLE (day date, incoming bigint, outgoing bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
SET statement_timeout = '30s'
AS $$
  SELECT
    (timezone('Asia/Kolkata', m.created_at))::date AS day,
    count(*) FILTER (WHERE m.sender_type = 'customer')::bigint AS incoming,
    count(*) FILTER (WHERE m.sender_type <> 'customer')::bigint AS outgoing
  FROM messages m
  JOIN conversations c ON c.id = m.conversation_id
  WHERE c.account_id = p_account_id
    AND public.is_account_member(p_account_id)
    AND (timezone('Asia/Kolkata', m.created_at))::date >= (
      (timezone('Asia/Kolkata', now()))::date - GREATEST(p_days, 1) + 1
    )
  GROUP BY 1
  ORDER BY 1;
$$;

ALTER FUNCTION public.dashboard_message_series(uuid, int) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.dashboard_message_series(uuid, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.dashboard_message_series(uuid, int) TO authenticated;

-- D) Per-template message status rollup (inbox + automation channels)
CREATE OR REPLACE FUNCTION public.template_message_status_agg(p_account_id uuid)
RETURNS TABLE (
  template_name text,
  sender_type text,
  status text,
  cnt bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
SET statement_timeout = '30s'
AS $$
  SELECT
    m.template_name,
    m.sender_type::text,
    m.status::text,
    count(*)::bigint AS cnt
  FROM messages m
  JOIN conversations c ON c.id = m.conversation_id
  WHERE c.account_id = p_account_id
    AND public.is_account_member(p_account_id)
    AND m.content_type = 'template'
    AND m.template_name IS NOT NULL
  GROUP BY m.template_name, m.sender_type, m.status;
$$;

ALTER FUNCTION public.template_message_status_agg(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.template_message_status_agg(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.template_message_status_agg(uuid) TO authenticated;