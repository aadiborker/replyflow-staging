import { describe, expect, it } from 'vitest';

import {
  extractShopifyOrderAttribution,
  extractWooOrderAttribution,
  hasAnyUtm,
  parseUtmFromUrl,
} from './order-attribution';

describe('parseUtmFromUrl', () => {
  it('parses full URLs', () => {
    const utm = parseUtmFromUrl(
      'https://campcocart.com/cart?utm_source=whatsapp&utm_medium=message&utm_campaign=abandoned_cart&utm_content=recover',
    );
    expect(utm.utm_source).toBe('whatsapp');
    expect(utm.utm_campaign).toBe('abandoned_cart');
    expect(utm.utm_content).toBe('recover');
  });

  it('parses Shopify relative landing_site', () => {
    const utm = parseUtmFromUrl(
      '/checkouts/cn/abc?utm_source=whatsapp&utm_campaign=shop',
    );
    expect(utm.utm_source).toBe('whatsapp');
    expect(utm.utm_campaign).toBe('shop');
  });

  it('returns empty when no UTM', () => {
    expect(hasAnyUtm(parseUtmFromUrl('https://campcocart.com/products/x'))).toBe(
      false,
    );
  });
});

describe('extractShopifyOrderAttribution', () => {
  it('reads landing_site UTMs and total', () => {
    const row = extractShopifyOrderAttribution({
      id: 1001,
      name: '#1001',
      currency: 'INR',
      total_price: '1499.00',
      current_total_price: '1499.00',
      email: 'a@example.com',
      landing_site:
        '/?utm_source=whatsapp&utm_medium=message&utm_campaign=abandoned_cart&utm_content=recover',
      billing_address: { phone: '+919999999999' },
      created_at: '2026-04-01T10:00:00Z',
    });
    expect(row).not.toBeNull();
    expect(row!.externalOrderId).toBe('1001');
    expect(row!.orderNumber).toBe('#1001');
    expect(row!.totalPrice).toBe(1499);
    expect(row!.utm.utm_campaign).toBe('abandoned_cart');
    expect(row!.utm.utm_source).toBe('whatsapp');
  });

  it('skips orders without UTM', () => {
    expect(
      extractShopifyOrderAttribution({
        id: 2,
        total_price: '10.00',
        landing_site: '/products/foo',
      }),
    ).toBeNull();
  });

  it('reads note_attributes UTMs', () => {
    const row = extractShopifyOrderAttribution({
      id: 3,
      total_price: '50',
      currency: 'inr',
      note_attributes: [
        { name: 'utm_source', value: 'whatsapp' },
        { name: 'utm_campaign', value: 'payment_failed' },
      ],
    });
    expect(row!.utm.utm_campaign).toBe('payment_failed');
  });
});

describe('extractWooOrderAttribution', () => {
  it('reads Woo attribution meta', () => {
    const row = extractWooOrderAttribution({
      id: 55,
      number: '55',
      currency: 'INR',
      total: '899.50',
      billing: { phone: '999', email: 'w@example.com' },
      meta_data: [
        { key: '_wc_order_attribution_utm_source', value: 'whatsapp' },
        { key: '_wc_order_attribution_utm_campaign', value: 'shop' },
        { key: '_wc_order_attribution_utm_content', value: 'funtan' },
      ],
      date_created_gmt: '2026-04-02 08:00:00',
    });
    expect(row).not.toBeNull();
    expect(row!.totalPrice).toBe(899.5);
    expect(row!.utm.utm_campaign).toBe('shop');
    expect(row!.utm.utm_content).toBe('funtan');
  });
});
