import { describe, expect, it } from 'vitest';

import {
  preferredTrackingNumber,
  shipmentDedupeKey,
} from './shipments';

describe('shipment helpers', () => {
  it('builds stable dedupe keys', () => {
    expect(shipmentDedupeKey('99', 'EK987654321IN', '1001')).toBe(
      '99:ek987654321in',
    );
    expect(shipmentDedupeKey('99', ' EK987654321IN ', '1001')).toBe(
      '99:ek987654321in',
    );
    expect(shipmentDedupeKey(null, 'EK1', '1001')).toBe('1001:ek1');
  });

  it('prefers bare tracking numbers over URLs', () => {
    expect(
      preferredTrackingNumber('EK987654321IN', 'EK987654321IN'),
    ).toBe('EK987654321IN');
    expect(
      preferredTrackingNumber(
        'https://www.indiapost.gov.in/t/x',
        'EK987654321IN',
      ),
    ).toBe('EK987654321IN');
    expect(
      preferredTrackingNumber('https://www.indiapost.gov.in/t/x', null),
    ).toBeNull();
    expect(preferredTrackingNumber('your tracking link', null)).toBeNull();
  });
});
