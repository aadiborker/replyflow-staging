-- ============================================================
-- 051_shopify_abandoned_item_count.sql
-- Store cart line-item quantity for abandoned WhatsApp templates.
-- Idempotent — safe to run multiple times.
-- ============================================================

ALTER TABLE shopify_abandoned_checkouts
  ADD COLUMN IF NOT EXISTS item_count integer;

COMMENT ON COLUMN shopify_abandoned_checkouts.item_count IS
  'Sum of line_item quantities from the Shopify checkout webhook (for {{2}} in abandoned templates).';
