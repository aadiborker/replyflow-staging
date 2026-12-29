/**
 * Explicit message columns for inbox thread loads. Avoids hauling every
 * future wide JSONB column when the bubble only needs this shape.
 */
export const MESSAGE_THREAD_SELECT = [
  "id",
  "conversation_id",
  "sender_type",
  "sender_id",
  "content_type",
  "content_text",
  "media_url",
  "template_name",
  "message_id",
  "status",
  "created_at",
  "reply_to_message_id",
  "interactive_reply_id",
  "interactive_payload",
  "error_message",
  "template_send_payload",
  "ai_generated",
].join(", ");

export const MESSAGE_REACTION_SELECT =
  "id, message_id, conversation_id, actor_type, actor_id, emoji, created_at";

export const PROFILE_ASSIGN_SELECT =
  "id, user_id, full_name, email, avatar_url, account_id, account_role";
