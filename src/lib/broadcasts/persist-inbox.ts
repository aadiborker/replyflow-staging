import type { SupabaseClient } from '@supabase/supabase-js';

import { resolveAuditUserId } from '@/lib/api/v1/contacts';
import {
  findOrCreateConversationForContact,
  resolveConversationByPhone,
} from '@/lib/whatsapp/resolve-conversation';
import {
  appendUnusedTemplateParamsToDisplay,
  buildTemplateSendPayload,
  renderTemplateBodyForDisplay,
} from '@/lib/whatsapp/send-message';
import { resolveTemplateButtonsForDisplay } from '@/lib/whatsapp/template-url-button';
import type { SendTimeParams } from '@/lib/whatsapp/template-send-builder';
import type { MessageTemplate, TemplateButton } from '@/types';

export interface PersistBroadcastInboxArgs {
  accountId: string;
  contactId?: string | null;
  phone?: string | null;
  templateName: string;
  templateLanguage?: string | null;
  template?: MessageTemplate | null;
  params?: string[];
  messageParams?: SendTimeParams;
  whatsappMessageId: string;
}

/**
 * Whether broadcast sends should also write an inbox message + bump the
 * conversation row. Default is OFF: each persist fans out over Supabase
 * Realtime (`messages` INSERT + `conversations` UPDATE) to every open
 * dashboard session, which dominated egress during large campaigns.
 *
 * Set BROADCAST_PERSIST_INBOX=true to restore chat-bubble mirroring.
 */
export function isBroadcastInboxPersistEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.BROADCAST_PERSIST_INBOX?.trim().toLowerCase() === 'true';
}

export function buildBroadcastInboxCopy(args: {
  templateName: string;
  template?: MessageTemplate | null;
  params?: string[];
  messageParams?: SendTimeParams;
  templateLanguage?: string | null;
}) {
  const templateSendPayload = buildTemplateSendPayload({
    language: args.templateLanguage,
    templateParams: args.params ?? [],
    templateMessageParams: args.messageParams,
  });
  const bodyParams = templateSendPayload.body ?? [];
  const bodyText = args.template?.body_text?.trim();
  const contentText = bodyText
    ? appendUnusedTemplateParamsToDisplay(
        bodyText,
        renderTemplateBodyForDisplay(bodyText, bodyParams),
        bodyParams,
      )
    : `[template: ${args.templateName}]`;

  let templateCta = null;
  if (args.template?.buttons?.length) {
    const displayButtons = resolveTemplateButtonsForDisplay(
      args.template.buttons as TemplateButton[],
      args.messageParams?.buttonParams ?? null,
    );
    if (displayButtons.length > 0) {
      templateCta = { kind: 'template_cta' as const, buttons: displayButtons };
    }
  }

  return {
    contentText,
    templateSendPayload,
    interactivePayload: templateCta,
  };
}

/**
 * After Meta accepts a broadcast template, optionally write the same
 * outbound row the inbox composer writes so the thread shows a chat
 * bubble. Best-effort: a DB failure here must not fail the send.
 *
 * Skipped unless BROADCAST_PERSIST_INBOX=true — see
 * {@link isBroadcastInboxPersistEnabled}. Campaign stats still live on
 * `broadcast_recipients`; inbound replies still create/update threads.
 */
export async function persistBroadcastTemplateToInbox(
  db: SupabaseClient,
  args: PersistBroadcastInboxArgs,
): Promise<void> {
  if (!isBroadcastInboxPersistEnabled()) return;

  try {
    let conversationId: string | null = null;

    if (args.contactId) {
      const ownerUserId = await resolveAuditUserId(db, args.accountId);
      conversationId = await findOrCreateConversationForContact(
        db,
        args.accountId,
        args.contactId,
        ownerUserId,
      );
    } else if (args.phone) {
      const resolved = await resolveConversationByPhone(
        db,
        args.accountId,
        args.phone,
      );
      conversationId = resolved.conversationId;
    }

    if (!conversationId) return;

    const copy = buildBroadcastInboxCopy(args);
    const { error: msgErr } = await db.from('messages').insert({
      conversation_id: conversationId,
      sender_type: 'agent',
      content_type: 'template',
      content_text: copy.contentText,
      template_name: args.templateName,
      template_send_payload: copy.templateSendPayload,
      interactive_payload: copy.interactivePayload,
      message_id: args.whatsappMessageId,
      status: 'sent',
    });
    if (msgErr) {
      console.error(
        '[broadcast] inbox persist failed:',
        msgErr.message,
      );
      return;
    }

    await db
      .from('conversations')
      .update({
        last_message_text: copy.contentText,
        last_message_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', conversationId);
  } catch (err) {
    console.error(
      '[broadcast] inbox persist threw:',
      err instanceof Error ? err.message : err,
    );
  }
}
