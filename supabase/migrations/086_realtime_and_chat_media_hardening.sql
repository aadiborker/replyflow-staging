-- Cost / security hardening:
--   1) Remove unused flow_runs Realtime publication (no app subscriber).
--   2) Make chat-media private; members read via signed URLs / RLS.
--      Meta outbound still works because upload/send paths mint signed URLs
--      that are publicly fetchable with the token query string.

-- 1) flow_runs was added to supabase_realtime in 010 but nothing in the
--    app calls .channel() for it — every run advance still hits Realtime WAL.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'flow_runs'
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE flow_runs;
  END IF;
END $$;

-- 2) chat-media: private bucket + account-scoped SELECT
UPDATE storage.buckets
SET public = false
WHERE id = 'chat-media';

DROP POLICY IF EXISTS "Chat media is publicly readable" ON storage.objects;
DROP POLICY IF EXISTS "Members can read chat media" ON storage.objects;
CREATE POLICY "Members can read chat media"
  ON storage.objects FOR SELECT
  USING (
    bucket_id = 'chat-media'
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND ('account-' || p.account_id::text) = (storage.foldername(name))[1]
    )
  );
