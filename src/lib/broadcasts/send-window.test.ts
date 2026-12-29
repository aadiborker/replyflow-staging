import { describe, expect, it } from 'vitest';

import {
  formatMinutesAsTime,
  isValidSendWindowRange,
  isWithinSendWindow,
  normalizeSendWindowInput,
  parseTimeToMinutes,
  toBroadcastSendWindowFields,
} from './send-window';

describe('parseTimeToMinutes', () => {
  it('parses HH:MM and HH:MM:SS', () => {
    expect(parseTimeToMinutes('09:00')).toBe(9 * 60);
    expect(parseTimeToMinutes('18:00:00')).toBe(18 * 60);
    expect(parseTimeToMinutes('00:30')).toBe(30);
  });

  it('rejects invalid values', () => {
    expect(parseTimeToMinutes('24:00')).toBeNull();
    expect(parseTimeToMinutes('9')).toBeNull();
    expect(parseTimeToMinutes('')).toBeNull();
  });
});

describe('isValidSendWindowRange', () => {
  it('requires start before end', () => {
    expect(isValidSendWindowRange('09:00', '18:00')).toBe(true);
    expect(isValidSendWindowRange('18:00', '09:00')).toBe(false);
    expect(isValidSendWindowRange('09:00', '09:00')).toBe(false);
  });
});

describe('isWithinSendWindow', () => {
  // 2026-12-02 04:30 UTC = 10:00 IST
  const tenAmIst = new Date('2026-12-02T04:30:00.000Z');
  // 2026-12-02 02:30 UTC = 08:00 IST
  const eightAmIst = new Date('2026-12-02T02:30:00.000Z');
  // 2026-12-02 12:30 UTC = 18:00 IST (exclusive end)
  const sixPmIst = new Date('2026-12-02T12:30:00.000Z');
  // 2026-12-02 13:00 UTC = 18:30 IST
  const sixThirtyPmIst = new Date('2026-12-02T13:00:00.000Z');

  const window = {
    enabled: true,
    start: '09:00',
    end: '18:00',
    timezone: 'Asia/Kolkata',
  };

  it('is always open when disabled', () => {
    expect(
      isWithinSendWindow(eightAmIst, { ...window, enabled: false }),
    ).toBe(true);
  });

  it('is open inside the IST window', () => {
    expect(isWithinSendWindow(tenAmIst, window)).toBe(true);
  });

  it('is closed before open and at/after exclusive end', () => {
    expect(isWithinSendWindow(eightAmIst, window)).toBe(false);
    expect(isWithinSendWindow(sixPmIst, window)).toBe(false);
    expect(isWithinSendWindow(sixThirtyPmIst, window)).toBe(false);
  });
});

describe('normalizeSendWindowInput / toBroadcastSendWindowFields', () => {
  it('clears times when disabled', () => {
    expect(toBroadcastSendWindowFields(normalizeSendWindowInput({
      enabled: false,
    })!)).toEqual({
      send_window_enabled: false,
      send_window_start: null,
      send_window_end: null,
      send_window_timezone: 'Asia/Kolkata',
    });
  });

  it('rejects inverted ranges when enabled', () => {
    expect(
      normalizeSendWindowInput({
        enabled: true,
        start: '18:00',
        end: '09:00',
      }),
    ).toBeNull();
  });
});

describe('formatMinutesAsTime', () => {
  it('pads hours and minutes', () => {
    expect(formatMinutesAsTime(9 * 60)).toBe('09:00');
    expect(formatMinutesAsTime(18 * 60 + 5)).toBe('18:05');
  });
});
