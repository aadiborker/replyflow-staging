// ============================================================
// message.sent outbound webhook helper.
//
// External CRMs that mirror the WhatsApp thread need bot/flow replies
// as well as inbound customer messages. `message.received` only covers
// inbound; this fires after an outbound send is accepted by Meta and
// persisted (or queued to persist).
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { dispatchWebhookEvent } from '@/lib/webhooks/deliver';

export type MessageSentWebhookData = {
  conversation_id: string;
  contact_id: string;
  whatsapp_message_id: string;
  content_type: string;
  text: string | null;
  sender_type: 'agent' | 'bot';
  template_name?: string | null;
};

/**
 * Fan-out `message.sent` to subscribed endpoints. Never throws
 * (`dispatchWebhookEvent` swallows errors).
 */
export async function dispatchMessageSentWebhook(
  db: SupabaseClient,
  accountId: string,
  data: MessageSentWebhookData,
): Promise<void> {
  const payload: Record<string, unknown> = {
    conversation_id: data.conversation_id,
    contact_id: data.contact_id,
    whatsapp_message_id: data.whatsapp_message_id,
    content_type: data.content_type,
    text: data.text,
    sender_type: data.sender_type,
  };
  if (data.template_name) {
    payload.template_name = data.template_name;
  }
  await dispatchWebhookEvent(db, accountId, 'message.sent', payload);
}
