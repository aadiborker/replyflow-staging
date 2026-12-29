import { describe, expect, it } from 'vitest';

import { buildUtmConversionReport } from './utm-conversions';

describe('buildUtmConversionReport', () => {
  it('aggregates clicks and orders by campaign', () => {
    const report = buildUtmConversionReport(
      [
        {
          utm_campaign: 'shop',
          utm_source: 'whatsapp',
          source_kind: 'flow_carousel',
          click_count: 10,
        },
        {
          utm_campaign: 'shop',
          utm_source: 'whatsapp',
          source_kind: 'flow_carousel',
          click_count: 5,
        },
        {
          utm_campaign: 'abandoned_cart',
          utm_source: 'whatsapp',
          source_kind: 'abandoned_cart',
          click_count: 2,
        },
      ],
      [
        {
          utm_campaign: 'shop',
          utm_source: 'whatsapp',
          total_price: '100.50',
          currency: 'INR',
        },
        {
          utm_campaign: 'shop',
          utm_source: 'whatsapp',
          total_price: 50,
          currency: 'INR',
        },
        {
          utm_campaign: 'payment_failed',
          utm_source: 'whatsapp',
          total_price: 200,
          currency: 'INR',
        },
      ],
    );

    expect(report.total_clicks).toBe(17);
    expect(report.total_orders).toBe(3);
    expect(report.total_revenue).toBe(350.5);
    expect(report.currency).toBe('INR');

    const shop = report.campaigns.find((c) => c.campaign === 'shop');
    expect(shop).toMatchObject({
      clicks: 15,
      orders: 2,
      revenue: 150.5,
    });

    const pay = report.campaigns.find((c) => c.campaign === 'payment_failed');
    expect(pay).toMatchObject({ clicks: 0, orders: 1, revenue: 200 });

    // Known campaigns always appear (even with no activity).
    expect(
      report.campaigns.some((c) => c.campaign === 'abandoned_cart'),
    ).toBe(true);
  });

  it('always includes abandoned_cart when empty', () => {
    const report = buildUtmConversionReport([], []);
    expect(report.campaigns.map((c) => c.campaign).sort()).toEqual(
      ['abandoned_cart', 'payment_failed', 'shop'].sort(),
    );
  });
});
