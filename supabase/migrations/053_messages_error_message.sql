-- ============================================================
-- 053_messages_error_message.sql
-- Persist Meta delivery-failure reason on inbox messages so agents
-- can see why a bubble shows the red X (not only broadcast_recipients).
-- Idempotent.
-- ============================================================

ALTER TABLE messages
  ADD COLUMN IF NOT EXISTS error_message text;

COMMENT ON COLUMN messages.error_message IS
  'Meta statuses[].errors summary when status=failed (inbox bubbles).';
