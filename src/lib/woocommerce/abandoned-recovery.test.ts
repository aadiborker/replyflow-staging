import { describe, expect, it, vi } from 'vitest';

import { parseAbandonedMoneyAmount } from './cart-abandonment';
import { markWooAbandonedCartRecovered } from './abandoned';

describe('parseAbandonedMoneyAmount', () => {
  it('parses plain and currency-prefixed totals', () => {
    expect(parseAbandonedMoneyAmount('1990.00')).toBe(1990);
    expect(parseAbandonedMoneyAmount('₹20')).toBe(20);
    expect(parseAbandonedMoneyAmount(150)).toBe(150);
    expect(parseAbandonedMoneyAmount(null)).toBe(0);
  });
});

function mockDb(opts: {
  lookupRows: Array<Record<string, unknown>>;
}) {
  const updateIn = vi.fn().mockResolvedValue({ error: null });
  const upsert = vi.fn().mockResolvedValue({ error: null });
  const insert = vi.fn().mockResolvedValue({ error: null });

  const db = {
    from: vi.fn((table: string) => {
      if (table === 'attributed_orders') {
        return { upsert };
      }
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              in: () => ({
                eq: async () => ({ data: opts.lookupRows, error: null }),
              }),
            }),
          }),
        }),
        update: (patch: Record<string, unknown>) => {
          if (patch.status === 'recovered') {
            return { in: updateIn };
          }
          return {
            eq: () => ({
              eq: () => ({
                eq: async () => ({ error: null }),
              }),
            }),
          };
        },
        insert,
      };
    }),
  };

  return { db, updateIn, upsert, insert };
}

describe('markWooAbandonedCartRecovered', () => {
  it('updates a sent cart to recovered and attributes the order', async () => {
    const sentRow = {
      id: 'cart-1',
      status: 'sent',
      phone: '9482345465',
      email: 'rajathballal22@gmail.com',
      checkout_url:
        'https://gramarajya.com/checkout/?wcf_ac_token=abc&utm_source=whatsapp&utm_medium=message&utm_campaign=abandoned_cart&utm_content=recover',
      sent_at: '2026-04-10T10:00:00.000Z',
    };

    const { db, updateIn, upsert } = mockDb({ lookupRows: [sentRow] });

    const result = await markWooAbandonedCartRecovered(db as never, {
      accountId: 'acc-1',
      storeUrl: 'https://gramarajya.com',
      payload: {
        order_status: 'completed',
        session_id: 'sess_99',
        phone_number: '9482345465',
        email: 'rajathballal22@gmail.com',
        cart_total: '1990.00',
        product_names: 'Coconut Oil GR-Cold press',
        checkout_url:
          'https://gramarajya.com/checkout/?wcf_ac_token=abc&utm_source=whatsapp&utm_medium=message&utm_campaign=abandoned_cart&utm_content=recover',
      },
      externalCartId: 'sess_99',
    });

    expect(result.recovered).toBe(true);
    expect(result.matched).toBe(1);
    expect(updateIn).toHaveBeenCalled();
    expect(upsert).toHaveBeenCalled();
    expect(result.attributed).toBe(true);
  });

  it('is idempotent when cart is already recovered', async () => {
    const recoveredRow = {
      id: 'cart-2',
      status: 'recovered',
      phone: '9482345465',
      email: null,
      checkout_url: null,
      sent_at: '2026-04-10T10:00:00.000Z',
    };

    const { db, updateIn } = mockDb({ lookupRows: [recoveredRow] });

    const result = await markWooAbandonedCartRecovered(db as never, {
      accountId: 'acc-1',
      storeUrl: 'https://gramarajya.com',
      payload: {
        order_status: 'completed',
        session_id: 'sess_2',
        phone_number: '9482345465',
        cart_total: '100',
      },
      externalCartId: 'sess_2',
    });

    expect(result.recovered).toBe(true);
    expect(updateIn).toHaveBeenCalled();
  });
});
