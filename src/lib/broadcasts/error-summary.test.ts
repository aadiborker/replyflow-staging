import { describe, expect, it } from 'vitest';
import {
  isRetryableBroadcastErrorCode,
  isRetryableBroadcastFailure,
  parseMetaErrorCode,
  recipientMatchesErrorCode,
  summarizeBroadcastErrors,
} from '@/lib/broadcasts/error-summary';

describe('parseMetaErrorCode', () => {
  it('extracts Meta numeric codes', () => {
    expect(
      parseMetaErrorCode(
        '#131026 — Message undeliverable — Message Undeliverable.',
      ),
    ).toBe('131026');
  });

  it('returns null when no code present', () => {
    expect(parseMetaErrorCode('No phone number on contact')).toBeNull();
  });
});

describe('summarizeBroadcastErrors', () => {
  it('groups failed recipients by code', () => {
    const rows = summarizeBroadcastErrors([
      {
        status: 'failed',
        error_message: '#131026 — Message undeliverable',
      },
      {
        status: 'failed',
        error_message: '#131049 — healthy ecosystem',
      },
      { status: 'delivered', error_message: null },
      {
        status: 'failed',
        error_message: '#131026 — Message undeliverable',
      },
    ]);
    expect(rows).toEqual([
      { code: '131026', count: 2 },
      { code: '131049', count: 1 },
    ]);
  });
});

describe('recipientMatchesErrorCode', () => {
  it('matches other bucket when no hash code', () => {
    expect(
      recipientMatchesErrorCode(
        { status: 'failed', error_message: 'Meta API error' },
        'other',
      ),
    ).toBe(true);
  });
});

describe('isRetryableBroadcastFailure', () => {
  it('skips #131026 undeliverable', () => {
    expect(isRetryableBroadcastErrorCode('131026')).toBe(false);
    expect(
      isRetryableBroadcastFailure({
        status: 'failed',
        error_message: '#131026 — Message undeliverable',
      }),
    ).toBe(false);
  });

  it('allows #131049, #130472, and Other', () => {
    expect(isRetryableBroadcastErrorCode('131049')).toBe(true);
    expect(isRetryableBroadcastErrorCode('130472')).toBe(true);
    expect(isRetryableBroadcastErrorCode('other')).toBe(true);
    expect(isRetryableBroadcastErrorCode(null)).toBe(true);
    expect(
      isRetryableBroadcastFailure({
        status: 'failed',
        error_message: '#131049 — healthy ecosystem',
      }),
    ).toBe(true);
    expect(
      isRetryableBroadcastFailure({
        status: 'failed',
        error_message: 'No phone number on contact',
      }),
    ).toBe(true);
  });
});
