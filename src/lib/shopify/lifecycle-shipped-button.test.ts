import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/tracking/tracked-links', () => ({
  createTrackedOutboundLink: vi.fn(async () => ({
    id: '1',
    code: 'AbCdEf',
    trackedUrl: 'https://replyflow.thewebpeople.co/l/AbCdEf',
  })),
}));

vi.mock('@/lib/site', () => ({
  SITE_URL: 'https://replyflow.thewebpeople.co',
}));

import { createTrackedOutboundLink } from '@/lib/tracking/tracked-links';
import { resolveShippedButtonDestination } from './lifecycle';

describe('resolveShippedButtonDestination', () => {
  beforeEach(() => {
    vi.mocked(createTrackedOutboundLink).mockClear();
  });

  it('wraps carrier URLs when the template button uses /l/{{1}}', async () => {
    const url = await resolveShippedButtonDestination({} as never, {
      accountId: 'acc',
      tracking: 'https://www.indiapost.gov.in/track/ABC123',
      displayCode: 'ABC123',
      buttons: [
        {
          type: 'URL',
          text: 'Track it here',
          url: 'https://replyflow.thewebpeople.co/l/{{1}}',
        },
      ],
    });
    expect(url).toBe('https://replyflow.thewebpeople.co/l/AbCdEf');
    expect(createTrackedOutboundLink).toHaveBeenCalledOnce();
    expect(createTrackedOutboundLink).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        displayCode: 'ABC123',
        sourceKind: 'order_shipped',
      }),
    );
  });

  it('passes through carrier URLs when the button domain matches send-time logic', async () => {
    const tracking = 'https://campcocart.com/track/ABC';
    const url = await resolveShippedButtonDestination({} as never, {
      accountId: 'acc',
      tracking,
      buttons: [
        {
          type: 'URL',
          text: 'Track it here',
          url: 'https://campcocart.com/{{1}}',
        },
      ],
    });
    expect(url).toBe(tracking);
    expect(createTrackedOutboundLink).not.toHaveBeenCalled();
  });

  it('returns null for bare tracking numbers', async () => {
    const url = await resolveShippedButtonDestination({} as never, {
      accountId: 'acc',
      tracking: 'EP123456789IN',
      buttons: [
        {
          type: 'URL',
          text: 'Track it here',
          url: 'https://replyflow.thewebpeople.co/l/{{1}}',
        },
      ],
    });
    expect(url).toBeNull();
  });
});
