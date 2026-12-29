import { describe, expect, it, vi } from 'vitest';

import { buildShopifyOrderStatusMessage } from './order-status';

vi.mock('./admin-api', () => ({
  findShopifyOrderByName: vi.fn(async () => ({
    name: '#1001',
    order_number: 1001,
    financial_status: 'paid',
    fulfillment_status: 'fulfilled',
    fulfillments: [
      {
        tracking_url: 'https://track.example/abc',
        tracking_number: 'ABC123',
        tracking_company: 'India Post',
      },
    ],
  })),
}));

vi.mock('@/lib/whatsapp/encryption', () => ({
  decrypt: () => 'token',
}));

vi.mock('@/lib/tracking/tracked-links', () => ({
  createTrackedOutboundLink: vi.fn(async () => ({
    code: 'AbCdEf',
    trackedUrl: 'https://replyflow.thewebpeople.co/l/AbCdEf',
    id: 'link-1',
  })),
}));

describe('buildShopifyOrderStatusMessage', () => {
  it('formats a found Shopify order with courier + tracked /l/ link', async () => {
    const db = {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: {
                shop_domain: 'campco.myshopify.com',
                access_token: 'enc',
              },
            }),
          }),
        }),
      }),
    } as never;

    const text = await buildShopifyOrderStatusMessage(db, 'acc', '#1001');
    expect(text).toContain('#1001');
    expect(text).toContain('Payment: paid');
    expect(text).toContain('Fulfillment: fulfilled');
    expect(text).toContain('Courier: India Post');
    expect(text).toContain('Tracking ID: ABC123');
    expect(text).toContain('https://replyflow.thewebpeople.co/l/AbCdEf');
    expect(text).not.toContain('https://track.example/abc');
    expect(text).not.toMatch(/templates are set up/i);
  });

  it('asks again when order ref is empty', async () => {
    const db = { from: vi.fn() } as never;
    const text = await buildShopifyOrderStatusMessage(db, 'acc', '  ');
    expect(text).toMatch(/order number/i);
  });
});
