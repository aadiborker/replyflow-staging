import { describe, expect, it, vi } from 'vitest';

import {
  CONTACT_DEDUPE_CANDIDATE_LIMIT,
  CONTACT_DEDUPE_SELECT,
  findExistingContact,
} from './dedupe';

describe('findExistingContact', () => {
  it('uses a narrow select and prefers phone_normalized exact match', async () => {
    const maybeSingle = vi.fn().mockResolvedValue({
      data: { id: 'c1', phone: '+919876543210', name: 'A' },
      error: null,
    });
    const eqNormalized = vi.fn(() => ({ limit: () => ({ maybeSingle }) }));
    const select = vi.fn(() => ({
      eq: vi.fn(() => ({
        eq: eqNormalized,
        like: vi.fn(),
      })),
    }));
    const db = { from: vi.fn(() => ({ select })) } as never;

    const found = await findExistingContact(
      db,
      'acc-1',
      '+91 98765 43210',
    );

    expect(found?.id).toBe('c1');
    expect(select).toHaveBeenCalledWith(CONTACT_DEDUPE_SELECT);
  });

  it('caps suffix-scan candidates', () => {
    expect(CONTACT_DEDUPE_CANDIDATE_LIMIT).toBe(50);
  });
});
