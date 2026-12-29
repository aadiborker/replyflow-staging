-- Query optimizations: supporting indexes + RPCs for audience listing,
-- dashboard response time, inbox companies, broadcast replies, and
-- date-bounded template analytics.

-- ---------------------------------------------------------------------------
-- A) Indexes for inbox filters, message threads, contact search
-- ---------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS btree_gin;

CREATE INDEX IF NOT EXISTS idx_messages_conversation_created
  ON public.messages (conversation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_sender
  ON public.messages (conversation_id, sender_type);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_template
  ON public.messages (conversation_id, content_type, template_name)
  WHERE content_type = 'template' AND template_name IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_conversations_account_status_last_message
  ON public.conversations (account_id, status, last_message_at DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS idx_contacts_account_created
  ON public.contacts (account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_contacts_account_name_trgm
  ON public.contacts USING gin (account_id, name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_contacts_account_phone_trgm
  ON public.contacts USING gin (account_id, phone gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_contacts_account_email_trgm
  ON public.contacts USING gin (account_id, email gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_contacts_account_company
  ON public.contacts (account_id, company)
  WHERE company IS NOT NULL AND btrim(company) <> '';

CREATE INDEX IF NOT EXISTS idx_flow_run_events_reply_meta
  ON public.flow_run_events (flow_run_id, event_type, ((payload ->> 'meta_message_id')))
  WHERE event_type = 'reply_received';

-- ---------------------------------------------------------------------------
-- B) Paginated broadcast audience contact ids (server-side exclude + limit)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.list_broadcast_audience_contact_ids(
  p_include_tag_ids uuid[] DEFAULT NULL,
  p_exclude_tag_ids uuid[] DEFAULT NULL,
  p_require_all_include boolean DEFAULT true,
  p_limit int DEFAULT 1000,
  p_offset int DEFAULT 0
)
RETURNS TABLE (id uuid, created_at timestamptz, total_count bigint)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
SET statement_timeout = '30s'
AS $$
DECLARE
  v_account_id uuid;
  v_include uuid[];
  v_exclude uuid[];
  v_n int;
  v_limit int := GREATEST(LEAST(COALESCE(p_limit, 1000), 5000), 0);
  v_offset int := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
  SELECT p.account_id INTO v_account_id
  FROM profiles p
  WHERE p.user_id = auth.uid()
  LIMIT 1;

  IF v_account_id IS NULL THEN
    RETURN;
  END IF;

  SELECT coalesce(array_agg(DISTINCT t.id), '{}'::uuid[])
  INTO v_include
  FROM tags t
  WHERE t.account_id = v_account_id
    AND p_include_tag_ids IS NOT NULL
    AND t.id = ANY (p_include_tag_ids);

  SELECT coalesce(array_agg(DISTINCT t.id), '{}'::uuid[])
  INTO v_exclude
  FROM tags t
  WHERE t.account_id = v_account_id
    AND p_exclude_tag_ids IS NOT NULL
    AND t.id = ANY (p_exclude_tag_ids);

  v_n := coalesce(cardinality(v_include), 0);

  IF p_include_tag_ids IS NOT NULL AND cardinality(p_include_tag_ids) > 0 AND v_n = 0 THEN
    RETURN;
  END IF;

  IF v_n = 0 THEN
    RETURN QUERY
    WITH base AS (
      SELECT c.id, c.created_at
      FROM contacts c
      WHERE c.account_id = v_account_id
        AND (
          cardinality(v_exclude) = 0
          OR NOT EXISTS (
            SELECT 1
            FROM contact_tags ct
            WHERE ct.contact_id = c.id
              AND ct.tag_id = ANY (v_exclude)
          )
        )
    ),
    counted AS (
      SELECT count(*)::bigint AS total_count FROM base
    )
    SELECT b.id, b.created_at, counted.total_count
    FROM base b
    CROSS JOIN counted
    ORDER BY b.created_at DESC, b.id DESC
    LIMIT v_limit
    OFFSET v_offset;
    RETURN;
  END IF;

  IF p_require_all_include THEN
    RETURN QUERY
    WITH tagged AS (
      SELECT ct.contact_id
      FROM contact_tags ct
      WHERE ct.tag_id = ANY (v_include)
      GROUP BY ct.contact_id
      HAVING count(DISTINCT ct.tag_id) = v_n
    ),
    base AS (
      SELECT c.id, c.created_at
      FROM tagged
      JOIN contacts c ON c.id = tagged.contact_id
      WHERE c.account_id = v_account_id
        AND (
          cardinality(v_exclude) = 0
          OR NOT EXISTS (
            SELECT 1
            FROM contact_tags ct2
            WHERE ct2.contact_id = c.id
              AND ct2.tag_id = ANY (v_exclude)
          )
        )
    ),
    counted AS (
      SELECT count(*)::bigint AS total_count FROM base
    )
    SELECT b.id, b.created_at, counted.total_count
    FROM base b
    CROSS JOIN counted
    ORDER BY b.created_at DESC, b.id DESC
    LIMIT v_limit
    OFFSET v_offset;
  ELSE
    RETURN QUERY
    WITH base AS (
      SELECT DISTINCT c.id, c.created_at
      FROM contact_tags ct
      JOIN contacts c ON c.id = ct.contact_id
      WHERE c.account_id = v_account_id
        AND ct.tag_id = ANY (v_include)
        AND (
          cardinality(v_exclude) = 0
          OR NOT EXISTS (
            SELECT 1
            FROM contact_tags ct2
            WHERE ct2.contact_id = c.id
              AND ct2.tag_id = ANY (v_exclude)
          )
        )
    ),
    counted AS (
      SELECT count(*)::bigint AS total_count FROM base
    )
    SELECT b.id, b.created_at, counted.total_count
    FROM base b
    CROSS JOIN counted
    ORDER BY b.created_at DESC, b.id DESC
    LIMIT v_limit
    OFFSET v_offset;
  END IF;
END;
$$;

ALTER FUNCTION public.list_broadcast_audience_contact_ids(uuid[], uuid[], boolean, int, int) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.list_broadcast_audience_contact_ids(uuid[], uuid[], boolean, int, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_broadcast_audience_contact_ids(uuid[], uuid[], boolean, int, int) TO authenticated;

-- ---------------------------------------------------------------------------
-- C) Dashboard first-response time aggregate (replaces 10k-row client scan)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dashboard_response_time(
  p_account_id uuid,
  p_since timestamptz,
  p_this_week_start timestamptz,
  p_last_week_start timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
SET statement_timeout = '30s'
AS $$
DECLARE
  r record;
  v_current uuid := NULL;
  v_pending timestamptz := NULL;
  v_diff_min double precision;
  v_dow int;
  v_counts int[] := ARRAY[0,0,0,0,0,0,0];
  v_sums double precision[] := ARRAY[0,0,0,0,0,0,0];
  v_this double precision[] := ARRAY[]::double precision[];
  v_last double precision[] := ARRAY[]::double precision[];
  v_buckets jsonb := '[]'::jsonb;
  i int;
  v_avg double precision;
BEGIN
  IF NOT public.is_account_member(p_account_id) THEN
    RETURN jsonb_build_object(
      'buckets', '[]'::jsonb,
      'this_week_avg', NULL,
      'last_week_avg', NULL
    );
  END IF;

  FOR r IN
    SELECT m.conversation_id, m.sender_type::text AS sender_type, m.created_at
    FROM messages m
    JOIN conversations c ON c.id = m.conversation_id
    WHERE c.account_id = p_account_id
      AND m.created_at >= p_since
    ORDER BY m.conversation_id, m.created_at
    LIMIT 10000
  LOOP
    IF v_current IS DISTINCT FROM r.conversation_id THEN
      v_current := r.conversation_id;
      v_pending := NULL;
    END IF;

    IF r.sender_type = 'customer' THEN
      IF v_pending IS NULL THEN
        v_pending := r.created_at;
      END IF;
    ELSIF v_pending IS NOT NULL THEN
      v_diff_min := EXTRACT(EPOCH FROM (r.created_at - v_pending)) / 60.0;
      IF v_diff_min >= 0 THEN
        -- Monday-first DOW in the session TimeZone (matches JS mondayIndex on local dates).
        v_dow := ((EXTRACT(DOW FROM v_pending)::int + 6) % 7);
        v_counts[v_dow + 1] := v_counts[v_dow + 1] + 1;
        v_sums[v_dow + 1] := v_sums[v_dow + 1] + v_diff_min;
        IF v_pending >= p_this_week_start THEN
          v_this := array_append(v_this, v_diff_min);
        ELSIF v_pending >= p_last_week_start AND v_pending < p_this_week_start THEN
          v_last := array_append(v_last, v_diff_min);
        END IF;
      END IF;
      v_pending := NULL;
    END IF;
  END LOOP;

  FOR i IN 0..6 LOOP
    IF v_counts[i + 1] > 0 THEN
      v_avg := v_sums[i + 1] / v_counts[i + 1];
    ELSE
      v_avg := NULL;
    END IF;
    v_buckets := v_buckets || jsonb_build_array(
      jsonb_build_object(
        'dow', i,
        'avg_minutes', v_avg,
        'samples', v_counts[i + 1]
      )
    );
  END LOOP;

  RETURN jsonb_build_object(
    'buckets', v_buckets,
    'this_week_avg', CASE WHEN cardinality(v_this) > 0 THEN (
      SELECT avg(x) FROM unnest(v_this) AS x
    ) ELSE NULL END,
    'last_week_avg', CASE WHEN cardinality(v_last) > 0 THEN (
      SELECT avg(x) FROM unnest(v_last) AS x
    ) ELSE NULL END
  );
END;
$$;

ALTER FUNCTION public.dashboard_response_time(uuid, timestamptz, timestamptz, timestamptz) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.dashboard_response_time(uuid, timestamptz, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.dashboard_response_time(uuid, timestamptz, timestamptz, timestamptz) TO authenticated;

-- ---------------------------------------------------------------------------
-- D) Distinct contact companies for inbox filter (searchable)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.list_contact_companies(
  p_account_id uuid,
  p_search text DEFAULT NULL,
  p_limit int DEFAULT 200
)
RETURNS TABLE (company text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
SET statement_timeout = '15s'
AS $$
  SELECT DISTINCT btrim(c.company) AS company
  FROM contacts c
  WHERE c.account_id = p_account_id
    AND public.is_account_member(p_account_id)
    AND c.company IS NOT NULL
    AND btrim(c.company) <> ''
    AND (
      p_search IS NULL
      OR btrim(p_search) = ''
      OR btrim(c.company) ILIKE '%' || btrim(p_search) || '%'
    )
  ORDER BY 1
  LIMIT GREATEST(LEAST(COALESCE(p_limit, 200), 500), 0);
$$;

ALTER FUNCTION public.list_contact_companies(uuid, text, int) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.list_contact_companies(uuid, text, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_contact_companies(uuid, text, int) TO authenticated;

-- ---------------------------------------------------------------------------
-- E) Broadcast replies in one query
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.list_broadcast_replies(p_broadcast_id uuid)
RETURNS TABLE (
  recipient_id uuid,
  contact_id uuid,
  contact_name text,
  phone text,
  replied_at timestamptz,
  tapped_button text,
  conversation_id uuid,
  message_id uuid,
  content_text text,
  content_type text,
  interactive_reply_id text,
  message_created_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
SET statement_timeout = '30s'
AS $$
  WITH replied AS (
    SELECT
      br.id AS recipient_id,
      br.contact_id,
      br.sent_at,
      br.replied_at,
      br.tapped_button,
      c.name AS contact_name,
      c.phone,
      conv.id AS conversation_id
    FROM broadcast_recipients br
    JOIN broadcasts b ON b.id = br.broadcast_id
    LEFT JOIN contacts c ON c.id = br.contact_id
    LEFT JOIN conversations conv
      ON conv.contact_id = br.contact_id
     AND conv.account_id = b.account_id
    WHERE br.broadcast_id = p_broadcast_id
      AND br.status = 'replied'
      AND public.is_account_member(b.account_id)
  ),
  first_msg AS (
    SELECT DISTINCT ON (r.recipient_id)
      r.recipient_id,
      m.id AS message_id,
      m.content_text,
      m.content_type::text AS content_type,
      m.interactive_reply_id,
      m.created_at AS message_created_at
    FROM replied r
    JOIN messages m ON m.conversation_id = r.conversation_id
    WHERE m.sender_type = 'customer'
      AND (
        r.sent_at IS NULL
        OR m.created_at >= r.sent_at - interval '5 seconds'
      )
    ORDER BY r.recipient_id, m.created_at ASC
  )
  SELECT
    r.recipient_id,
    r.contact_id,
    r.contact_name,
    r.phone,
    r.replied_at,
    r.tapped_button,
    r.conversation_id,
    fm.message_id,
    fm.content_text,
    fm.content_type,
    fm.interactive_reply_id,
    fm.message_created_at
  FROM replied r
  LEFT JOIN first_msg fm ON fm.recipient_id = r.recipient_id
  ORDER BY r.replied_at DESC NULLS LAST;
$$;

ALTER FUNCTION public.list_broadcast_replies(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.list_broadcast_replies(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_broadcast_replies(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- F) Date-bounded template message status agg (keeps sender_type split)
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.template_message_status_agg(uuid);

CREATE OR REPLACE FUNCTION public.template_message_status_agg(
  p_account_id uuid,
  p_from timestamptz DEFAULT NULL,
  p_to timestamptz DEFAULT NULL
)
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
    AND (p_from IS NULL OR m.created_at >= p_from)
    AND (p_to IS NULL OR m.created_at <= p_to)
  GROUP BY m.template_name, m.sender_type, m.status;
$$;

ALTER FUNCTION public.template_message_status_agg(uuid, timestamptz, timestamptz) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.template_message_status_agg(uuid, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.template_message_status_agg(uuid, timestamptz, timestamptz) TO authenticated;

-- ---------------------------------------------------------------------------
-- G) Flow inbound duplicate check (single indexed lookup)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.flow_inbound_already_seen(
  p_account_id uuid,
  p_contact_id uuid,
  p_meta_message_id text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
SET statement_timeout = '10s'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM flow_run_events e
    JOIN flow_runs r ON r.id = e.flow_run_id
    WHERE r.account_id = p_account_id
      AND r.contact_id = p_contact_id
      AND e.event_type = 'reply_received'
      AND e.payload->>'meta_message_id' = p_meta_message_id
  );
$$;

ALTER FUNCTION public.flow_inbound_already_seen(uuid, uuid, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.flow_inbound_already_seen(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.flow_inbound_already_seen(uuid, uuid, text) TO service_role;
