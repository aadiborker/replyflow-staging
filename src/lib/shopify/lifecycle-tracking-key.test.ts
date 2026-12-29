import { describe, expect, it } from 'vitest';

import {
  hasUsableTracking,
  trackingNotifyEventKey,
} from './lifecycle';

describe('tracking notify helpers', () => {
  it('rejects placeholder tracking', () => {
    expect(hasUsableTracking('your tracking link')).toBe(false);
    expect(hasUsableTracking('')).toBe(false);
    expect(trackingNotifyEventKey('99', 'your tracking link')).toBeNull();
  });

  it('builds a stable key per fulfillment + tracking', () => {
    expect(trackingNotifyEventKey('99', 'EP123IN')).toBe('99:ep123in');
    expect(trackingNotifyEventKey('99', ' EP123IN ')).toBe('99:ep123in');
    expect(
      trackingNotifyEventKey('99', 'https://www.indiapost.gov.in/t/ABC'),
    ).toBe('99:https://www.indiapost.gov.in/t/abc');
  });
});
