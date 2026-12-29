import { describe, expect, it, vi } from 'vitest';
import {
  buildBroadcastInboxCopy,
  isBroadcastInboxPersistEnabled,
  persistBroadcastTemplateToInbox,
} from './persist-inbox';
import type { MessageTemplate } from '@/types';

const template = {
  id: 't1',
  user_id: 'u1',
  name: 'order_confirmed',
  category: 'Utility',
  language: 'en_US',
  body_text: 'Hello {{1}}, order {{2}} is confirmed.',
  created_at: '2026-01-01T00:00:00Z',
} as MessageTemplate;

describe('buildBroadcastInboxCopy', () => {
  it('fills template variables for the chat bubble', () => {
    const copy = buildBroadcastInboxCopy({
      templateName: 'order_confirmed',
      template,
      params: ['Aadi', 'CAMPCO-42'],
    });
    expect(copy.contentText).toBe('Hello Aadi, order CAMPCO-42 is confirmed.');
    expect(copy.templateSendPayload.body).toEqual(['Aadi', 'CAMPCO-42']);
  });

  it('falls back to the template name when body text is missing', () => {
    const copy = buildBroadcastInboxCopy({
      templateName: 'promo',
      template: null,
    });
    expect(copy.contentText).toBe('[template: promo]');
  });
});

describe('isBroadcastInboxPersistEnabled', () => {
  it('is off by default to avoid Realtime egress during campaigns', () => {
    expect(isBroadcastInboxPersistEnabled({})).toBe(false);
    expect(isBroadcastInboxPersistEnabled({ BROADCAST_PERSIST_INBOX: '' })).toBe(
      false,
    );
    expect(
      isBroadcastInboxPersistEnabled({ BROADCAST_PERSIST_INBOX: 'false' }),
    ).toBe(false);
  });

  it('turns on only for an explicit true value', () => {
    expect(
      isBroadcastInboxPersistEnabled({ BROADCAST_PERSIST_INBOX: 'true' }),
    ).toBe(true);
    expect(
      isBroadcastInboxPersistEnabled({ BROADCAST_PERSIST_INBOX: ' TRUE ' }),
    ).toBe(true);
  });
});

describe('persistBroadcastTemplateToInbox', () => {
  it('does not touch the database when inbox persist is disabled', async () => {
    const previous = process.env.BROADCAST_PERSIST_INBOX;
    delete process.env.BROADCAST_PERSIST_INBOX;
    const from = vi.fn();
    try {
      await persistBroadcastTemplateToInbox(
        { from } as never,
        {
          accountId: 'acc-1',
          contactId: 'c-1',
          templateName: 'promo',
          whatsappMessageId: 'wamid.1',
        },
      );
      expect(from).not.toHaveBeenCalled();
    } finally {
      if (previous === undefined) delete process.env.BROADCAST_PERSIST_INBOX;
      else process.env.BROADCAST_PERSIST_INBOX = previous;
    }
  });
});
