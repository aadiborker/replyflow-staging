import crypto from 'crypto';
import { describe, expect, it } from 'vitest';

import {
  abandonedWebhookToken,
  verifyAbandonedWebhookToken,
  verifyWooWebhookSignature,
} from './hmac';

describe('verifyWooWebhookSignature', () => {
  it('accepts a valid base64 HMAC-SHA256 signature', () => {
    const secret = 'woo-secret';
    const body = '{"id":1}';
    const signature = crypto
      .createHmac('sha256', secret)
      .update(body, 'utf8')
      .digest('base64');
    expect(verifyWooWebhookSignature(body, signature, secret)).toBe(true);
  });

  it('rejects a wrong signature or missing header', () => {
    expect(verifyWooWebhookSignature('{}', 'nope', 'secret')).toBe(false);
    expect(verifyWooWebhookSignature('{}', null, 'secret')).toBe(false);
  });
});

describe('abandonedWebhookToken', () => {
  it('accepts the derived URL token and rejects guesses', () => {
    const connectionId = '11111111-1111-1111-1111-111111111111';
    const secret = 'woo-secret';
    const token = abandonedWebhookToken(connectionId, secret);
    expect(verifyAbandonedWebhookToken(connectionId, secret, token)).toBe(true);
    expect(
      verifyAbandonedWebhookToken(connectionId, secret, 'deadbeef'),
    ).toBe(false);
    expect(verifyAbandonedWebhookToken(connectionId, secret, null)).toBe(false);
  });
});
