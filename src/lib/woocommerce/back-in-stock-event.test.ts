import { describe, expect, it } from 'vitest';
import { backInStockEventKey } from './back-in-stock-event';

const subscription = {
  email: 'rajath@example.com',
  phone: '+919482345465',
  productId: '3658',
  variationId: '0',
  subscribedDate: 'December 18, 2026',
};

describe('backInStockEventKey', () => {
  it('keeps a repeated delivery idempotent', () => {
    expect(backInStockEventKey({ ...subscription, deliveryId: 'delivery-1' }))
      .toBe(backInStockEventKey({ ...subscription, deliveryId: 'delivery-1' }));
  });

  it('allows a new same-day mail-sent delivery for the same subscriber and product', () => {
    expect(backInStockEventKey({ ...subscription, deliveryId: 'delivery-1' }))
      .not.toBe(backInStockEventKey({ ...subscription, deliveryId: 'delivery-2' }));
  });
});
