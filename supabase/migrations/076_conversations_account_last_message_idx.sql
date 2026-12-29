-- Speed up Inbox "newest first" paging under account RLS.
-- Without this, ordering 30k+ conversations by last_message_at times out
-- for the authenticated role (~8s statement_timeout).

CREATE INDEX IF NOT EXISTS idx_conversations_account_last_message
  ON conversations (account_id, last_message_at DESC NULLS LAST);
