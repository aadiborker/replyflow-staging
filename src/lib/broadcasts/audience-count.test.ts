import { describe, expect, it, vi } from 'vitest';
import { countBroadcastAudience } from './audience-count';

type Supabase = Parameters<typeof countBroadcastAudience>[0];

describe('countBroadcastAudience', () => {
  it.each([
    { excluded: undefined, expected: 7872 },
    { excluded: ['excluded'], expected: 1000 },
  ])(
    'uses one server count with exclusions $excluded',
    async ({ excluded, expected }) => {
      // Migration 079 computes the intersection and exclusions in SQL. No
      // contact IDs should be downloaded for a count, even for large lists.
      const rpc = vi
        .fn()
        .mockResolvedValue({ data: String(expected), error: null });
      const supabase = { rpc } as unknown as Supabase;
      await expect(
        countBroadcastAudience(supabase, {
          type: 'tags',
          tagIds: ['set-6', 'campco-member'],
          excludeTagIds: excluded,
        })
      ).resolves.toBe(expected);
      expect(rpc).toHaveBeenCalledTimes(1);
      expect(rpc).toHaveBeenCalledWith('count_broadcast_audience', {
        p_include_tag_ids: ['set-6', 'campco-member'],
        p_exclude_tag_ids: excluded ?? null,
        p_require_all_include: true,
      });
    }
  );
});
