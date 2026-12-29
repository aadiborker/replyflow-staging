import { describe, expect, it } from 'vitest';

import {
  extractAbandonedCartTotal,
  extractAbandonedCheckoutUrl,
  extractAbandonedCouponCode,
  extractAbandonedCustomerName,
  extractAbandonedEmail,
  extractAbandonedExternalId,
  extractAbandonedItemCount,
  extractAbandonedOrderStatus,
  extractAbandonedPhone,
  extractAbandonedProductNames,
  isAbandonedRecovered,
  parseAbandonedMoneyAmount,
} from './cart-abandonment';

describe('Cart Abandonment Recovery payload extractors', () => {
  const sample = {
    first_name: 'Priya',
    last_name: 'Sharma',
    email: 'priya@example.com',
    phone_number: '+919876543210',
    checkout_url: 'https://shop.example/checkout/?wcf_ac_token=abc',
    product_names: 'Ragi Flour, Jaggery Powder',
    cart_total: '₹20',
    coupon_code: 'abcgefgh',
    order_status: 'abandoned',
    session_id: 'sess_42',
  };

  it('extracts contact, url, status, and items', () => {
    expect(extractAbandonedPhone(sample)).toBe('+919876543210');
    expect(extractAbandonedEmail(sample)).toBe('priya@example.com');
    expect(extractAbandonedCustomerName(sample)).toBe('Priya Sharma');
    expect(extractAbandonedCheckoutUrl(sample)).toContain('wcf_ac_token');
    expect(extractAbandonedOrderStatus(sample)).toBe('abandoned');
    expect(extractAbandonedExternalId(sample)).toBe('sess_42');
    expect(extractAbandonedItemCount(sample)).toBe(2);
    expect(extractAbandonedCartTotal(sample)).toBe('₹20');
    expect(extractAbandonedCouponCode(sample)).toBe('abcgefgh');
    expect(isAbandonedRecovered('completed')).toBe(true);
    expect(parseAbandonedMoneyAmount(sample.cart_total)).toBe(20);
  });

  it('keeps product_names text and counts amp-separated products', () => {
    const payload = {
      product_names: 'Product1, Product2 & Product3',
    };
    expect(extractAbandonedProductNames(payload)).toBe(
      'Product1, Product2 & Product3',
    );
    expect(extractAbandonedItemCount(payload)).toBe(3);
  });
});

