-- Use the same local midnight boundaries as the other dashboard cards.
-- Invoker rights keep both message sources subject to workspace RLS.
CREATE OR REPLACE FUNCTION public.dashboard_sent_counts(
  p_yesterday timestamptz, p_today timestamptz, p_tomorrow timestamptz
) RETURNS TABLE (today_count bigint, yesterday_count bigint)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH outbound AS (
    SELECT coalesce(nullif(m.message_id, ''), 'message:' || m.id) AS send_id,
           m.created_at AS sent_time, false AS campaign, m.status = 'failed' AS failed
    FROM messages m
    WHERE m.sender_type IN ('agent', 'bot')
      AND m.status IN ('sent', 'delivered', 'read', 'failed')
      AND m.created_at >= p_yesterday AND m.created_at < p_tomorrow
    UNION ALL
    SELECT coalesce(nullif(r.whatsapp_message_id, ''), 'broadcast:' || r.id),
           r.sent_at, true, r.status = 'failed'
    FROM broadcast_recipients r
    WHERE r.status IN ('sent', 'delivered', 'read', 'replied', 'failed')
      AND r.sent_at >= p_yesterday AND r.sent_at < p_tomorrow
  ), sends AS (
    -- Prefer the original broadcast timestamp over the optional inbox copy.
    SELECT coalesce(min(sent_time) FILTER (WHERE campaign), min(sent_time)) AS sent_time
    FROM outbound GROUP BY send_id HAVING NOT bool_or(failed)
  )
  SELECT count(*) FILTER (WHERE sent_time >= p_today),
         count(*) FILTER (WHERE sent_time < p_today)
  FROM sends;
$$;
REVOKE ALL ON FUNCTION public.dashboard_sent_counts(timestamptz,timestamptz,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.dashboard_sent_counts(timestamptz,timestamptz,timestamptz) TO authenticated;
