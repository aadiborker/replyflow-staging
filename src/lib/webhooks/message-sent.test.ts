import { beforeEach, describe, expect, it, vi } from 'vitest';

const dispatchWebhookEvent = vi.fn();

vi.mock('@/lib/webhooks/deliver', () => ({
  dispatchWebhookEvent: (...args: unknown[]) => dispatchWebhookEvent(...args),
}));

import { dispatchMessageSentWebhook } from './message-sent';

describe('dispatchMessageSentWebhook', () => {
  beforeEach(() => {
    dispatchWebhookEvent.mockReset();
    dispatchWebhookEvent.mockResolvedValue(undefined);
  });

  it('dispatches message.sent with sender_type', async () => {
    const db = {} as never;
    await dispatchMessageSentWebhook(db, 'acct-1', {
      conversation_id: 'conv-1',
      contact_id: 'ct-1',
      whatsapp_message_id: 'wamid.abc',
      content_type: 'interactive',
      text: 'Choose a question',
      sender_type: 'bot',
    });

    expect(dispatchWebhookEvent).toHaveBeenCalledWith(db, 'acct-1', 'message.sent', {
      conversation_id: 'conv-1',
      contact_id: 'ct-1',
      whatsapp_message_id: 'wamid.abc',
      content_type: 'interactive',
      text: 'Choose a question',
      sender_type: 'bot',
    });
  });

  it('includes template_name only when set', async () => {
    const db = {} as never;
    await dispatchMessageSentWebhook(db, 'acct-1', {
      conversation_id: 'conv-1',
      contact_id: 'ct-1',
      whatsapp_message_id: 'wamid.t',
      content_type: 'template',
      text: 'Hi',
      sender_type: 'agent',
      template_name: 'intro_message_no_call_planned3',
    });

    expect(dispatchWebhookEvent).toHaveBeenCalledWith(
      db,
      'acct-1',
      'message.sent',
      expect.objectContaining({
        template_name: 'intro_message_no_call_planned3',
        sender_type: 'agent',
      }),
    );
  });
});
