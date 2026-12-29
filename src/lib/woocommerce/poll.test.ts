import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';

import { sendLifecycleTemplate } from './lifecycle';
import { pollWooCommerceOrders } from './poll';
import { listWooOrders } from './rest-api';
import { observeOrderStatus } from './status';

vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: () => 'test-key' }));
vi.mock('./rest-api', () => ({ listWooOrders: vi.fn() }));
vi.mock('./status', () => ({ observeOrderStatus: vi.fn() }));
vi.mock('./lifecycle', () => ({
  firstNameFrom: () => 'Priya',
  sendLifecycleTemplate: vi.fn(),
}));

function database(polledThrough: string | null) {
  const row = {
    id: 'connection-1',
    account_id: 'account-1',
    store_url: 'https://example.com',
    polled_through: polledThrough,
    order_template_name: 'order_confirmation2',
    shipped_template_name: 'order_shipped2',
    cancelled_template_name: 'order_cancelled2',
    delivered_template_name: 'order_delivered2',
    order_template_language: 'en',
  };
  return {
    from: () => ({
      select: () => ({ eq: () => ({ or: async () => ({ data: [row] }) }) }),
      update: () => ({ eq: () => ({ eq: () => ({ or: async () => ({}) }) }) }),
    }),
  } as unknown as SupabaseClient;
}

const statuses = ['processing', 'processing', 'shipped', 'shipped', 'cancelled', 'completed'];

function fixture() {
  vi.clearAllMocks();
  vi.mocked(listWooOrders).mockImplementation(async function* () {
    for (const status of statuses) {
      yield {
        id: 42,
        number: '10482',
        status,
        currency: 'INR',
        total: '750.00',
        line_items: [
          { name: 'Ragi Flour', quantity: 2 },
          { name: 'Jaggery Powder', quantity: 1 },
        ],
        billing: { phone: '+919876543210' },
      };
    }
  });
  vi.mocked(observeOrderStatus)
    .mockResolvedValueOnce('processing-transition')
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce('shipped-transition')
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce('cancelled-transition')
    .mockResolvedValueOnce('completed-transition');
}

describe('WooCommerce read-only polling', () => {
  it('records the initial scan without sending historical notifications', async () => {
    fixture();
    expect(await pollWooCommerceOrders(database(null))).toEqual({
      stores: 1, orders: 6, sent: 0, failed: 0,
    });
    expect(observeOrderStatus).toHaveBeenCalledTimes(6);
    expect(sendLifecycleTemplate).not.toHaveBeenCalled();
  });

  it('sends only mapped transitions with the first name and order number', async () => {
    fixture();
    expect(await pollWooCommerceOrders(database('2020-01-01T00:00:00Z'))).toEqual({
      stores: 1, orders: 6, sent: 4, failed: 0,
    });
    expect(vi.mocked(sendLifecycleTemplate).mock.calls.map(([, send]) => [
      send.templateName, send.templateParams,
    ])).toEqual([
      ['order_confirmation2', ['Priya', '10482', 'Ragi Flour x 2 | Jaggery Powder x 1', '₹750.00']],
      ['order_shipped2', ['Priya', '#10482']],
      ['order_cancelled2', ['Priya', '#10482']],
      ['order_delivered2', ['Priya', '#10482']],
    ]);
  });
});
