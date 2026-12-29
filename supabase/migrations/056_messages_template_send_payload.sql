-- ============================================================
-- 056_messages_template_send_payload.sql
-- Store Meta send-time template params so agents can Retry a
-- failed template from the inbox (same name / body / buttons).
--
-- Idempotent — safe to run multiple times.
-- ============================================================

ALTER TABLE messages
  ADD COLUMN IF NOT EXISTS template_send_payload JSONB;

COMMENT ON COLUMN messages.template_send_payload IS
  'Send-time template params: { language, body[], buttonParams?, headerText?, ... } for inbox Retry.';
