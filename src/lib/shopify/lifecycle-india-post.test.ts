import { describe, expect, it } from 'vitest';

import {
  buildIndiaPostTrackingUrl,
  isIndiaPostCarrier,
  resolveFulfillmentTracking,
} from './lifecycle';

describe('India Post tracking resolution', () => {
  it('detects common Shopify carrier labels', () => {
    expect(isIndiaPostCarrier('India Post')).toBe(true);
    expect(isIndiaPostCarrier('India Post - Domestic')).toBe(true);
    expect(isIndiaPostCarrier('Speed Post')).toBe(true);
    expect(isIndiaPostCarrier('Delhivery')).toBe(false);
  });

  it('builds an India Post tracker URL from number + carrier', () => {
    const resolved = resolveFulfillmentTracking({
      tracking_number: 'EP123456789IN',
      tracking_company: 'India Post',
    });
    expect(resolved.display).toBe('EP123456789IN');
    expect(resolved.carrier).toBe('India Post');
    expect(resolved.destinationUrl).toBe(
      buildIndiaPostTrackingUrl('EP123456789IN'),
    );
    expect(resolved.destinationUrl).toContain(
      'consignmentnumber=EP123456789IN',
    );
  });

  it('prefers Shopify tracking_url when present', () => {
    const resolved = resolveFulfillmentTracking({
      tracking_number: 'EP123456789IN',
      tracking_company: 'India Post',
      tracking_url: 'https://shopify.example/track/1',
    });
    expect(resolved.destinationUrl).toBe('https://shopify.example/track/1');
    expect(resolved.display).toBe('EP123456789IN');
  });

  it('does not invent a URL for unknown carriers with only a number', () => {
    const resolved = resolveFulfillmentTracking({
      tracking_number: 'ABC123',
      tracking_company: 'Delhivery',
    });
    expect(resolved.display).toBe('ABC123');
    expect(resolved.destinationUrl).toBeNull();
  });
});
