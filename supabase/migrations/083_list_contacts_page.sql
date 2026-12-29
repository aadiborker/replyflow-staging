-- ============================================================
-- 083_list_contacts_page.sql
--
-- Unfiltered Contacts list (no tag filter) was timing out on
-- Campco-scale accounts: PostgREST `.select(..., { count: 'exact' })`
-- under RLS re-checks is_account_member per row and the authenticated
-- role's ~8s statement_timeout kills the exact COUNT.
--
-- Same fix pattern as 075 (tag filters): SECURITY DEFINER scoped to
-- the caller's profile.account_id, windowed total_count, 30s timeout.
-- ============================================================

CREATE OR REPLACE FUNCTION public.list_contacts_page(
  p_search text DEFAULT NULL,
  p_limit int DEFAULT 25,
  p_offset int DEFAULT 0
)
RETURNS TABLE (contact contacts, total_count bigint)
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
  matched AS (
    SELECT c.id, c.created_at
    FROM contacts c
    JOIN caller ca ON ca.account_id = c.account_id
    WHERE p_search IS NULL
      OR btrim(p_search) = ''
      OR c.name ILIKE '%' || btrim(p_search) || '%'
      OR c.phone ILIKE '%' || btrim(p_search) || '%'
      OR c.email ILIKE '%' || btrim(p_search) || '%'
  ),
  -- Separate count (index-friendly when p_search is null) instead of
  -- count(*) OVER(), which forces a full matched materialization.
  counted AS (
    SELECT count(*)::bigint AS total_count FROM matched
  ),
  page AS (
    SELECT m.id
    FROM matched m
    ORDER BY m.created_at DESC, m.id
    LIMIT GREATEST(COALESCE(p_limit, 25), 0)
    OFFSET GREATEST(COALESCE(p_offset, 0), 0)
  )
  SELECT c AS contact, counted.total_count
  FROM page
  CROSS JOIN counted
  JOIN contacts c ON c.id = page.id
  ORDER BY c.created_at DESC, c.id;
$$;

ALTER FUNCTION public.list_contacts_page(text, int, int) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.list_contacts_page(text, int, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_contacts_page(text, int, int) TO authenticated;
