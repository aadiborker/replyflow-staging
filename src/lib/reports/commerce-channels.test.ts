import { describe, expect, it } from 'vitest';

import {
  buildCommerceChannelReport,
  resolveCommerceChannel,
} from './commerce-channels';

describe('resolveCommerceChannel', () => {
  it('prefers source_kind over campaign', () => {
    expect(resolveCommerceChannel('shop', 'abandoned_cart')).toBe(
      'abandoned_cart',
    );
    expect(resolveCommerceChannel(null, 'flow_carousel')).toBe('shop');
    expect(resolveCommerceChannel(null, 'payment_failed')).toBe(
      'payment_failed',
    );
  });

  it('falls back to utm_campaign', () => {
    expect(resolveCommerceChannel('abandoned_cart', null)).toBe(
      'abandoned_cart',
    );
    expect(resolveCommerceChannel('dkr_shop', null)).toBe('shop');
    expect(resolveCommerceChannel('newsletter', null)).toBe('other');
  });
});

describe('buildCommerceChannelReport', () => {
  it('aggregates by channel and product detail', () => {
    const report = buildCommerceChannelReport(
      [
        {
          utm_campaign: 'shop',
          utm_source: 'whatsapp',
          utm_content: 'forest-honey',
          label: 'Forest Honey',
          source_kind: 'flow_carousel',
          click_count: 4,
        },
        {
          utm_campaign: 'shop',
          utm_source: 'whatsapp',
          utm_content: 'forest-honey',
          label: 'Forest Honey',
          source_kind: 'flow_carousel',
          click_count: 1,
        },
        {
          utm_campaign: 'abandoned_cart',
          utm_source: 'whatsapp',
          utm_content: null,
          label: null,
          source_kind: 'abandoned_cart',
          click_count: 2,
        },
      ],
      [
        {
          utm_campaign: 'shop',
          utm_source: 'whatsapp',
          utm_content: 'forest-honey',
          total_price: 100,
          currency: 'INR',
        },
        {
          utm_campaign: 'payment_failed',
          utm_source: 'whatsapp',
          utm_content: null,
          total_price: 50,
          currency: 'INR',
        },
      ],
    );

    expect(report.total_clicks).toBe(7);
    expect(report.total_orders).toBe(2);
    expect(report.total_revenue).toBe(150);
    expect(report.currency).toBe('INR');

    const shop = report.channels.find((c) => c.id === 'shop');
    expect(shop).toMatchObject({ clicks: 5, orders: 1, revenue: 100 });

    const abandoned = report.channels.find((c) => c.id === 'abandoned_cart');
    expect(abandoned).toMatchObject({ clicks: 2, orders: 0, revenue: 0 });

    const pay = report.channels.find((c) => c.id === 'payment_failed');
    expect(pay).toMatchObject({ clicks: 0, orders: 1, revenue: 50 });

    const honey = report.details.find((d) => d.key === 'forest-honey');
    expect(honey).toMatchObject({
      channel: 'shop',
      label: 'Forest Honey',
      clicks: 5,
      orders: 1,
      revenue: 100,
    });
  });

  it('always includes primary channels when empty', () => {
    const report = buildCommerceChannelReport([], []);
    expect(report.channels.map((c) => c.id)).toEqual([
      'shop',
      'abandoned_cart',
      'payment_failed',
    ]);
  });
});
