-- ============================================================
-- 075_optimize_filter_contacts_by_tags.sql
--
-- Contacts tag filters were timing out on large accounts
-- (~50k+ contacts / Campco Member) because:
--   1. SECURITY INVOKER made RLS re-check is_account_member on
--      every contact_tags row before the join could narrow, and
--   2. the authenticated role's ~8s statement_timeout killed the
--      windowed count over tens of thousands of matches.
--
-- Fix: SECURITY DEFINER scoped to the caller's profile.account_id,
-- start from contact_tags (indexed by tag_id), then join contacts.
-- Raise statement_timeout on these RPCs only.
-- ============================================================

CREATE OR REPLACE FUNCTION public.filter_contacts_by_all_tags(
  p_tag_ids UUID[],
  p_search TEXT DEFAULT NULL,
  p_limit INT DEFAULT 25,
  p_offset INT DEFAULT 0
)
RETURNS TABLE (contact contacts, total_count BIGINT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
SET statement_timeout = '30s'
AS $$
  WITH caller AS (
    SELECT p.account_id
    FROM profiles p
    WHERE p.user_id = auth.uid()
    LIMIT 1
  ),
  selected_tags AS (
    SELECT DISTINCT t.id AS tag_id
    FROM tags t
    JOIN caller c ON c.account_id = t.account_id
    WHERE t.id = ANY(p_tag_ids)
  ),
  tag_n AS (
    SELECT count(*)::int AS n FROM selected_tags
  ),
  tagged AS (
    SELECT ct.contact_id
    FROM contact_tags ct
    JOIN selected_tags st ON st.tag_id = ct.tag_id
    GROUP BY ct.contact_id
    HAVING count(*) = (SELECT n FROM tag_n)
      AND (SELECT n FROM tag_n) > 0
  ),
  matched AS (
    SELECT c.id, c.created_at
    FROM tagged tg
    JOIN contacts c ON c.id = tg.contact_id
    JOIN caller ca ON ca.account_id = c.account_id
    WHERE p_search IS NULL
      OR c.name ILIKE '%' || p_search || '%'
      OR c.phone ILIKE '%' || p_search || '%'
      OR c.email ILIKE '%' || p_search || '%'
  ),
  page AS (
    SELECT m.id, count(*) OVER() AS total_count
    FROM matched m
    ORDER BY m.created_at DESC, m.id
    LIMIT p_limit OFFSET p_offset
  )
  SELECT c AS contact, page.total_count
  FROM page
  JOIN contacts c ON c.id = page.id
  ORDER BY c.created_at DESC, c.id;
$$;

CREATE OR REPLACE FUNCTION public.filter_contacts_by_tags(
  p_tag_ids UUID[],
  p_search TEXT DEFAULT NULL,
  p_limit INT DEFAULT 25,
  p_offset INT DEFAULT 0
)
RETURNS TABLE (contact contacts, total_count BIGINT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
SET statement_timeout = '30s'
AS $$
  WITH caller AS (
    SELECT p.account_id
    FROM profiles p
    WHERE p.user_id = auth.uid()
    LIMIT 1
  ),
  selected_tags AS (
    SELECT DISTINCT t.id AS tag_id
    FROM tags t
    JOIN caller c ON c.account_id = t.account_id
    WHERE t.id = ANY(p_tag_ids)
  ),
  matched AS (
    SELECT DISTINCT c.id, c.created_at
    FROM contact_tags ct
    JOIN selected_tags st ON st.tag_id = ct.tag_id
    JOIN contacts c ON c.id = ct.contact_id
    JOIN caller ca ON ca.account_id = c.account_id
    WHERE p_search IS NULL
      OR c.name ILIKE '%' || p_search || '%'
      OR c.phone ILIKE '%' || p_search || '%'
      OR c.email ILIKE '%' || p_search || '%'
  ),
  page AS (
    SELECT m.id, count(*) OVER() AS total_count
    FROM matched m
    ORDER BY m.created_at DESC, m.id
    LIMIT p_limit OFFSET p_offset
  )
  SELECT c AS contact, page.total_count
  FROM page
  JOIN contacts c ON c.id = page.id
  ORDER BY c.created_at DESC, c.id;
$$;

ALTER FUNCTION public.filter_contacts_by_all_tags(UUID[], TEXT, INT, INT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.filter_contacts_by_all_tags(UUID[], TEXT, INT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.filter_contacts_by_all_tags(UUID[], TEXT, INT, INT) TO authenticated;

ALTER FUNCTION public.filter_contacts_by_tags(UUID[], TEXT, INT, INT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.filter_contacts_by_tags(UUID[], TEXT, INT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.filter_contacts_by_tags(UUID[], TEXT, INT, INT) TO authenticated;
