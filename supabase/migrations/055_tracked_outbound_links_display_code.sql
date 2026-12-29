-- ============================================================
-- 055_tracked_outbound_links_display_code.sql
-- Optional copyable value (e.g. India Post consignment ID) shown
-- on the /l/{code} landing page for order_shipped CTAs.
--
-- Idempotent — safe to run multiple times.
-- ============================================================

ALTER TABLE tracked_outbound_links
  ADD COLUMN IF NOT EXISTS display_code text;

COMMENT ON COLUMN tracked_outbound_links.display_code IS
  'Bare tracking / offer code shown on the public /l/{code} page for copy-to-clipboard.';
