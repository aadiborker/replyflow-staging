import { describe, expect, it } from 'vitest';

import {
  campcoAbandonedCheckoutUrl,
  campcoPaymentRetryUrl,
  campcoShopUrl,
  withUtmParams,
} from './utm';

describe('withUtmParams', () => {
  it('adds UTM params and keeps existing query', () => {
    const out = withUtmParams(
      'https://campcocart.com/checkouts/ac/abc/recover?key=1',
      {
        utm_source: 'whatsapp',
        utm_medium: 'message',
        utm_campaign: 'abandoned_cart',
        utm_content: 'recover',
      },
    );
    const u = new URL(out);
    expect(u.searchParams.get('key')).toBe('1');
    expect(u.searchParams.get('utm_source')).toBe('whatsapp');
    expect(u.searchParams.get('utm_medium')).toBe('message');
    expect(u.searchParams.get('utm_campaign')).toBe('abandoned_cart');
    expect(u.searchParams.get('utm_content')).toBe('recover');
  });
});

describe('campcoShopUrl', () => {
  it('tags product links for the WhatsApp shop flow', () => {
    const out = campcoShopUrl(
      'https://campcocart.com/products/campco-funtan-dark-chocolate',
    );
    const u = new URL(out);
    expect(u.searchParams.get('utm_source')).toBe('whatsapp');
    expect(u.searchParams.get('utm_medium')).toBe('message');
    expect(u.searchParams.get('utm_campaign')).toBe('shop');
    expect(u.searchParams.get('utm_content')).toBe(
      'campco-funtan-dark-chocolate',
    );
  });
});

describe('campcoAbandonedCheckoutUrl', () => {
  it('tags recover links', () => {
    const out = campcoAbandonedCheckoutUrl(
      'https://campcocart.com/767/checkouts/ac/x/recover?key=z',
    );
    const u = new URL(out);
    expect(u.searchParams.get('utm_campaign')).toBe('abandoned_cart');
    expect(u.searchParams.get('utm_content')).toBe('recover');
    expect(u.searchParams.get('key')).toBe('z');
  });
});

describe('campcoPaymentRetryUrl', () => {
  it('tags payment retry / authenticate links and keeps key=', () => {
    const out = campcoPaymentRetryUrl(
      'https://campcocart.com/767/orders/abc/authenticate?key=z',
    );
    const u = new URL(out);
    expect(u.searchParams.get('utm_source')).toBe('whatsapp');
    expect(u.searchParams.get('utm_medium')).toBe('message');
    expect(u.searchParams.get('utm_campaign')).toBe('payment_failed');
    expect(u.searchParams.get('utm_content')).toBe('retry');
    expect(u.searchParams.get('key')).toBe('z');
  });
});
