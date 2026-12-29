import { describe, expect, it } from 'vitest';

import {
  extractOrderCustomerName,
  extractOrderGrandTotal,
  extractOrderItemsSummary,
  extractOrderNumber,
  extractOrderNumberPlain,
  extractOrderPhone,
  extractOrderStatus,
  extractTracking,
} from './order';

describe('woocommerce order extractors', () => {
  const order = {
    id: 42,
    number: '1042',
    status: 'Processing',
    currency: 'INR',
    total: '750.00',
    line_items: [
      { name: 'Ragi Flour', quantity: 2 },
      { name: 'Jaggery Powder', quantity: 1 },
    ],
    billing: {
      first_name: 'Ada',
      last_name: 'Lovelace',
      phone: '+919876543210',
      email: 'ada@example.com',
    },
    meta_data: [
      { key: '_tracking_number', value: 'IN123' },
      { key: '_tracking_url', value: 'https://track.example/IN123' },
    ],
  };

  it('extracts phone, name, number, status', () => {
    expect(extractOrderPhone(order)).toBe('+919876543210');
    expect(extractOrderCustomerName(order)).toBe('Ada Lovelace');
    expect(extractOrderNumber(order)).toBe('#1042');
    expect(extractOrderNumberPlain(order)).toBe('1042');
    expect(extractOrderStatus(order)).toBe('processing');
    expect(extractOrderStatus({ status: 'wc-processing' })).toBe('processing');
  });

  it('extracts items summary and grand total for order confirmation', () => {
    expect(extractOrderItemsSummary(order)).toBe(
      'Ragi Flour x 2 | Jaggery Powder x 1',
    );
    expect(extractOrderGrandTotal(order)).toBe('₹750.00');
  });

  it('prefers tracking URL over number', () => {
    expect(extractTracking(order)).toBe('https://track.example/IN123');
  });

  it('parses shipment tracking plugin JSON meta', () => {
    const withPlugin = {
      ...order,
      meta_data: [
        {
          key: '_wc_shipment_tracking_items',
          value: JSON.stringify([
            {
              tracking_number: 'ABC',
              tracking_link: 'https://carrier.example/ABC',
            },
          ]),
        },
      ],
    };
    expect(extractTracking(withPlugin)).toBe('https://carrier.example/ABC');
  });
});
