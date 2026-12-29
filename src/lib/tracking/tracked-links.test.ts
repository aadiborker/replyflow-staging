import { describe, expect, it, vi } from 'vitest';

import {
  resolveDisplayCode,
  rewriteFlowNodesWithTrackedLinks,
  shouldShowTrackLandingPage,
} from './tracked-links';

describe('resolveDisplayCode', () => {
  it('prefers an explicit bare tracking number', () => {
    expect(
      resolveDisplayCode(
        'https://www.indiapost.gov.in/t?consignmentnumber=OTHER',
        'EK987654321IN',
      ),
    ).toBe('EK987654321IN');
  });

  it('extracts India Post consignmentnumber from the destination URL', () => {
    expect(
      resolveDisplayCode(
        'https://www.indiapost.gov.in/_layouts/15/dop.portal.tracking/trackconsignment.aspx?consignmentnumber=EK987654321IN',
        null,
      ),
    ).toBe('EK987654321IN');
  });
});

describe('shouldShowTrackLandingPage', () => {
  it('only shows for order_shipped with a display code', () => {
    expect(
      shouldShowTrackLandingPage({
        sourceKind: 'order_shipped',
        displayCode: 'EK1',
      }),
    ).toBe(true);
    expect(
      shouldShowTrackLandingPage({
        sourceKind: 'payment_failed',
        displayCode: 'EK1',
      }),
    ).toBe(false);
    expect(
      shouldShowTrackLandingPage({
        sourceKind: 'order_shipped',
        displayCode: null,
      }),
    ).toBe(false);
  });
});


describe('rewriteFlowNodesWithTrackedLinks', () => {
  it('wraps carousel product URLs and leaves other nodes alone', async () => {
    const insert = vi.fn().mockReturnValue({
      select: () => ({
        single: async () => ({
          data: { id: 'link-1', code: 'abc123XY' },
          error: null,
        }),
      }),
    });
    const db = { from: vi.fn(() => ({ insert })) } as never;

    const nodes = await rewriteFlowNodesWithTrackedLinks(db, {
      accountId: 'acc-1',
      flowId: 'flow-1',
      nodes: [
        {
          node_key: 'welcome',
          node_type: 'send_message',
          config: { text: 'Hi' },
        },
        {
          node_key: 'premium',
          node_type: 'send_carousel',
          config: {
            cards: [
              {
                body: 'Funtan\n50 g',
                button_label: 'Buy now',
                button_url:
                  'https://campcocart.com/products/funtan?utm_source=whatsapp&utm_campaign=shop',
              },
            ],
          },
        },
      ],
    });

    expect(nodes[0].config).toEqual({ text: 'Hi' });
    const url = (nodes[1].config as { cards: Array<{ button_url: string }> })
      .cards[0].button_url;
    expect(url).toMatch(/\/l\/abc123XY$/);
    expect(insert).toHaveBeenCalled();
  });

  it('wraps send_message buy_url for See all online collection links', async () => {
    const insert = vi.fn().mockReturnValue({
      select: () => ({
        single: async () => ({
          data: { id: 'link-2', code: 'colLink1' },
          error: null,
        }),
      }),
    });
    const db = { from: vi.fn(() => ({ insert })) } as never;

    const nodes = await rewriteFlowNodesWithTrackedLinks(db, {
      accountId: 'acc-1',
      flowId: 'flow-1',
      nodes: [
        {
          node_key: 'see_all_premium',
          node_type: 'send_message',
          config: {
            text: 'Browse Premium',
            buy_url:
              'https://campcocart.com/collections/premium-chocolate?utm_source=whatsapp',
          },
        },
      ],
    });

    expect((nodes[0].config as { buy_url: string }).buy_url).toMatch(
      /\/l\/colLink1$/,
    );
  });
});
