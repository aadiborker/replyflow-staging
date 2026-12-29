-- Scale follow-ups:
-- 1) Report aggregates (no 50k message page loops)
-- 2) Audience count with tag exclusions (single integer, no ID sets)
-- 3) Export jobs table + private storage bucket for async CSV downloads

-- ---------------------------------------------------------------------------
-- A) Outbound inbox/bot messages grouped by status + template_name
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.report_outbound_message_agg(
  p_account_id uuid,
  p_from timestamptz,
  p_to timestamptz
)
RETURNS TABLE (status text, template_name text, cnt bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
SET statement_timeout = '60s'
AS $$
  SELECT
    m.status::text AS status,
    nullif(btrim(m.template_name), '') AS template_name,
    count(*)::bigint AS cnt
  FROM messages m
  JOIN conversations c ON c.id = m.conversation_id
  WHERE c.account_id = p_account_id
    AND public.is_account_member(p_account_id)
    AND m.sender_type IN ('agent', 'bot')
    AND m.created_at >= p_from
    AND m.created_at <= p_to
  GROUP BY m.status, nullif(btrim(m.template_name), '');
$$;

ALTER FUNCTION public.report_outbound_message_agg(uuid, timestamptz, timestamptz) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.report_outbound_message_agg(uuid, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.report_outbound_message_agg(uuid, timestamptz, timestamptz) TO authenticated;

-- Delivered/read only (message-cost report)
CREATE OR REPLACE FUNCTION public.report_outbound_delivered_by_template(
  p_account_id uuid,
  p_from timestamptz,
  p_to timestamptz
)
RETURNS TABLE (template_name text, cnt bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
SET statement_timeout = '60s'
AS $$
  SELECT
    nullif(btrim(m.template_name), '') AS template_name,
    count(*)::bigint AS cnt
  FROM messages m
  JOIN conversations c ON c.id = m.conversation_id
  WHERE c.account_id = p_account_id
    AND public.is_account_member(p_account_id)
    AND m.sender_type IN ('agent', 'bot')
    AND m.status IN ('delivered', 'read')
    AND m.created_at >= p_from
    AND m.created_at <= p_to
  GROUP BY nullif(btrim(m.template_name), '');
$$;

ALTER FUNCTION public.report_outbound_delivered_by_template(uuid, timestamptz, timestamptz) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.report_outbound_delivered_by_template(uuid, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.report_outbound_delivered_by_template(uuid, timestamptz, timestamptz) TO authenticated;

-- Template-message report: inbox/bot template rows
CREATE OR REPLACE FUNCTION public.report_template_message_status_agg(
  p_account_id uuid,
  p_from timestamptz,
  p_to timestamptz
)
RETURNS TABLE (template_name text, status text, cnt bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
SET statement_timeout = '60s'
AS $$
  SELECT
    btrim(m.template_name) AS template_name,
    m.status::text AS status,
    count(*)::bigint AS cnt
  FROM messages m
  JOIN conversations c ON c.id = m.conversation_id
  WHERE c.account_id = p_account_id
    AND public.is_account_member(p_account_id)
    AND m.sender_type IN ('agent', 'bot')
    AND m.template_name IS NOT NULL
    AND btrim(m.template_name) <> ''
    AND m.created_at >= p_from
    AND m.created_at <= p_to
  GROUP BY btrim(m.template_name), m.status;
$$;

ALTER FUNCTION public.report_template_message_status_agg(uuid, timestamptz, timestamptz) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.report_template_message_status_agg(uuid, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.report_template_message_status_agg(uuid, timestamptz, timestamptz) TO authenticated;

-- Broadcast recipients not already represented as inbox messages (by wamid)
CREATE OR REPLACE FUNCTION public.report_template_broadcast_recipient_agg(
  p_account_id uuid,
  p_from timestamptz,
  p_to timestamptz
)
RETURNS TABLE (template_name text, status text, cnt bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
SET statement_timeout = '60s'
AS $$
  SELECT
    btrim(b.template_name) AS template_name,
    br.status::text AS status,
    count(*)::bigint AS cnt
  FROM broadcast_recipients br
  JOIN broadcasts b ON b.id = br.broadcast_id
  WHERE b.account_id = p_account_id
    AND public.is_account_member(p_account_id)
    AND b.status IN ('sent', 'failed', 'sending')
    AND b.created_at >= p_from
    AND b.created_at <= p_to
    AND b.template_name IS NOT NULL
    AND btrim(b.template_name) <> ''
    AND (
      br.whatsapp_message_id IS NULL
      OR NOT EXISTS (
        SELECT 1
        FROM messages m
        JOIN conversations c ON c.id = m.conversation_id
        WHERE c.account_id = p_account_id
          AND m.message_id = br.whatsapp_message_id
      )
    )
  GROUP BY btrim(b.template_name), br.status;
$$;

ALTER FUNCTION public.report_template_broadcast_recipient_agg(uuid, timestamptz, timestamptz) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.report_template_broadcast_recipient_agg(uuid, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.report_template_broadcast_recipient_agg(uuid, timestamptz, timestamptz) TO authenticated;

-- ---------------------------------------------------------------------------
-- B) Audience count with include/exclude tags (no ID materialization)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.count_broadcast_audience(
  p_include_tag_ids uuid[] DEFAULT NULL,
  p_exclude_tag_ids uuid[] DEFAULT NULL,
  p_require_all_include boolean DEFAULT true
)
RETURNS bigint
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
  v_count bigint;
BEGIN
  SELECT p.account_id INTO v_account_id
  FROM profiles p
  WHERE p.user_id = auth.uid()
  LIMIT 1;

  IF v_account_id IS NULL THEN
    RETURN 0;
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
    RETURN 0;
  END IF;

  IF v_n = 0 THEN
    -- type = all (optionally minus exclude tags)
    SELECT count(*)::bigint INTO v_count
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
      );
    RETURN coalesce(v_count, 0);
  END IF;

  IF p_require_all_include THEN
    SELECT count(*)::bigint INTO v_count
    FROM (
      SELECT ct.contact_id
      FROM contact_tags ct
      WHERE ct.tag_id = ANY (v_include)
      GROUP BY ct.contact_id
      HAVING count(DISTINCT ct.tag_id) = v_n
    ) tagged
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
      );
  ELSE
    SELECT count(DISTINCT c.id)::bigint INTO v_count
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
      );
  END IF;

  RETURN coalesce(v_count, 0);
END;
$$;

ALTER FUNCTION public.count_broadcast_audience(uuid[], uuid[], boolean) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.count_broadcast_audience(uuid[], uuid[], boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.count_broadcast_audience(uuid[], uuid[], boolean) TO authenticated;

-- ---------------------------------------------------------------------------
-- C) Async export jobs + private storage bucket
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.data_exports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL,
  ref_id uuid,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'ready', 'failed')),
  file_name text,
  storage_path text,
  error_message text,
  row_count integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_data_exports_account_created
  ON public.data_exports (account_id, created_at DESC);

ALTER TABLE public.data_exports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Members can read own account exports" ON public.data_exports;
CREATE POLICY "Members can read own account exports"
  ON public.data_exports FOR SELECT
  USING (public.is_account_member(account_id));

DROP POLICY IF EXISTS "Members can insert own exports" ON public.data_exports;
CREATE POLICY "Members can insert own exports"
  ON public.data_exports FOR INSERT
  WITH CHECK (
    public.is_account_member(account_id)
    AND user_id = auth.uid()
  );

DROP POLICY IF EXISTS "Members can update own account exports" ON public.data_exports;
CREATE POLICY "Members can update own account exports"
  ON public.data_exports FOR UPDATE
  USING (public.is_account_member(account_id));

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'account-exports',
  'account-exports',
  false,
  52428800, -- 50 MB
  ARRAY['text/csv', 'text/plain', 'application/octet-stream']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Members can read account exports" ON storage.objects;
CREATE POLICY "Members can read account exports"
  ON storage.objects FOR SELECT
  USING (
    bucket_id = 'account-exports'
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.user_id = auth.uid()
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
    )
  );

DROP POLICY IF EXISTS "Members can upload account exports" ON storage.objects;
CREATE POLICY "Members can upload account exports"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'account-exports'
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.user_id = auth.uid()
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
    )
  );

DROP POLICY IF EXISTS "Members can update account exports" ON storage.objects;
CREATE POLICY "Members can update account exports"
  ON storage.objects FOR UPDATE
  USING (
    bucket_id = 'account-exports'
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.user_id = auth.uid()
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
    )
  );

DROP POLICY IF EXISTS "Members can delete account exports" ON storage.objects;
CREATE POLICY "Members can delete account exports"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'account-exports'
    AND EXISTS (
      SELECT 1 FROM profiles p
      WHERE p.user_id = auth.uid()
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
    )
  );
