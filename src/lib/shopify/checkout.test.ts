import { describe, expect, it } from 'vitest';

import { extractCheckoutItemCount } from './checkout';

describe('extractCheckoutItemCount', () => {
  it('sums line item quantities', () => {
    expect(
      extractCheckoutItemCount({
        line_items: [{ quantity: 2 }, { quantity: 1 }, { quantity: 3 }],
      }),
    ).toBe(6);
  });

  it('counts missing quantity as 1', () => {
    expect(
      extractCheckoutItemCount({
        line_items: [{ title: 'Bar' }, { quantity: 2 }],
      }),
    ).toBe(3);
  });

  it('returns 0 when there are no line items', () => {
    expect(extractCheckoutItemCount({})).toBe(0);
    expect(extractCheckoutItemCount({ line_items: [] })).toBe(0);
  });
});
