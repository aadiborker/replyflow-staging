// POST /api/whatsapp/messages/[id]/retry — resend a failed outbound message.

import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import type {
  InteractiveMessagePayload,
  TemplateSendPayload,
} from '@/types';
import {
  sendMessageToConversation,
  SendMessageError,
  templateSendPayloadToMessageParams,
} from '@/lib/whatsapp/send-message';

function isInteractivePayload(
  value: unknown,
): value is InteractiveMessagePayload {
  if (!value || typeof value !== 'object') return false;
  const kind = (value as { kind?: unknown }).kind;
  return kind === 'buttons' || kind === 'list';
}

function isTemplateSendPayload(value: unknown): value is TemplateSendPayload {
  if (!value || typeof value !== 'object') return false;
  const v = value as TemplateSendPayload;
  return typeof v.language === 'string' && Array.isArray(v.body);
}

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent');

    const limit = checkRateLimit(`send:${userId}`, RATE_LIMITS.send);
    if (!limit.success) {
      return rateLimitResponse(limit);
    }

    const { id: messageId } = await context.params;
    if (!messageId?.trim()) {
      return NextResponse.json({ error: 'message id required' }, { status: 400 });
    }

    const { data: failed, error: msgErr } = await supabase
      .from('messages')
      .select(
        'id, conversation_id, sender_type, content_type, content_text, media_url, template_name, status, interactive_payload, template_send_payload',
      )
      .eq('id', messageId)
      .maybeSingle();

    if (msgErr || !failed) {
      return NextResponse.json({ error: 'Message not found' }, { status: 404 });
    }

    if (failed.status !== 'failed') {
      return NextResponse.json(
        { error: 'Only failed messages can be retried' },
        { status: 400 },
      );
    }

    if (failed.sender_type !== 'agent' && failed.sender_type !== 'bot') {
      return NextResponse.json(
        { error: 'Only outbound messages can be retried' },
        { status: 400 },
      );
    }

    const { data: conversation, error: convErr } = await supabase
      .from('conversations')
      .select('id')
      .eq('id', failed.conversation_id)
      .eq('account_id', accountId)
      .maybeSingle();

    if (convErr || !conversation) {
      return NextResponse.json(
        { error: 'Conversation not found' },
        { status: 404 },
      );
    }

    const contentType = failed.content_type as string;

    try {
      if (contentType === 'template') {
        if (!failed.template_name) {
          return NextResponse.json(
            { error: 'Failed template message is missing template_name' },
            { status: 400 },
          );
        }
        if (isTemplateSendPayload(failed.template_send_payload)) {
          const payload = failed.template_send_payload;
          const messageParams = templateSendPayloadToMessageParams(payload);
          const result = await sendMessageToConversation(supabase, accountId, {
            conversationId: failed.conversation_id,
            messageType: 'template',
            templateName: failed.template_name,
            templateLanguage: payload.language,
            templateParams: payload.body,
            templateMessageParams: messageParams,
          });

          return NextResponse.json({
            ok: true,
            mode: 'template',
            message_id: result.messageId,
            whatsapp_message_id: result.whatsappMessageId,
          });
        }

        // Older failed templates have no stored params — resend the
        // rendered body as free-form text (works only inside the 24h
        // customer session; Meta rejects it outside that window).
        const text = failed.content_text?.trim();
        if (!text) {
          return NextResponse.json(
            {
              error:
                'This failed template has no stored send params and no text to resend. Use the template picker.',
            },
            { status: 400 },
          );
        }
        const result = await sendMessageToConversation(supabase, accountId, {
          conversationId: failed.conversation_id,
          messageType: 'text',
          contentText: text,
        });
        return NextResponse.json({
          ok: true,
          mode: 'text_fallback',
          message_id: result.messageId,
          whatsapp_message_id: result.whatsappMessageId,
        });
      }

      if (contentType === 'text') {
        const text = failed.content_text?.trim();
        if (!text) {
          return NextResponse.json(
            { error: 'Failed message has no text to resend' },
            { status: 400 },
          );
        }
        const result = await sendMessageToConversation(supabase, accountId, {
          conversationId: failed.conversation_id,
          messageType: 'text',
          contentText: text,
        });
        return NextResponse.json({
          ok: true,
          message_id: result.messageId,
          whatsapp_message_id: result.whatsappMessageId,
        });
      }

      if (
        contentType === 'image' ||
        contentType === 'video' ||
        contentType === 'audio' ||
        contentType === 'document'
      ) {
        if (!failed.media_url) {
          return NextResponse.json(
            { error: 'Failed media message is missing media_url' },
            { status: 400 },
          );
        }
        const result = await sendMessageToConversation(supabase, accountId, {
          conversationId: failed.conversation_id,
          messageType: contentType,
          mediaUrl: failed.media_url,
          contentText: failed.content_text,
        });
        return NextResponse.json({
          ok: true,
          message_id: result.messageId,
          whatsapp_message_id: result.whatsappMessageId,
        });
      }

      if (
        contentType === 'interactive' &&
        isInteractivePayload(failed.interactive_payload)
      ) {
        const result = await sendMessageToConversation(supabase, accountId, {
          conversationId: failed.conversation_id,
          messageType: 'interactive',
          interactivePayload: failed.interactive_payload,
        });
        return NextResponse.json({
          ok: true,
          message_id: result.messageId,
          whatsapp_message_id: result.whatsappMessageId,
        });
      }

      return NextResponse.json(
        { error: `Cannot retry messages of type "${contentType}"` },
        { status: 400 },
      );
    } catch (err) {
      if (err instanceof SendMessageError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      throw err;
    }
  } catch (err) {
    return toErrorResponse(err);
  }
}
