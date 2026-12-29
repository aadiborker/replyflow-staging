import { describe, expect, it } from 'vitest';

import {
  bodyVariableCountFromText,
  buildOrderShippedBodyParams,
} from './lifecycle';

describe('buildOrderShippedBodyParams', () => {
  it('uses name / order / tracking for 3-variable templates', () => {
    expect(
      buildOrderShippedBodyParams({
        firstName: 'Megha',
        orderNumber: 'CC1292',
        carrier: 'India Post',
        trackingNumber: 'EK987654321IN',
        bodyVariableCount: 3,
      }),
    ).toEqual(['Megha', 'CC1292', 'EK987654321IN']);
  });

  it('inserts courier before tracking for 4-variable templates', () => {
    expect(
      buildOrderShippedBodyParams({
        firstName: 'Megha',
        orderNumber: 'CC1292',
        carrier: 'India Post',
        trackingNumber: 'EK987654321IN',
        bodyVariableCount: 4,
      }),
    ).toEqual(['Megha', 'CC1292', 'India Post', 'EK987654321IN']);
  });
});

describe('bodyVariableCountFromText', () => {
  it('reads the highest {{n}} index', () => {
    expect(
      bodyVariableCountFromText(
        'Hi {{1}}, order {{2}}. Courier: {{3}}\nTracking: {{4}}',
      ),
    ).toBe(4);
  });
});
