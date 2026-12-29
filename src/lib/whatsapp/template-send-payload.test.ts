import { describe, expect, it } from 'vitest';

import {
  buildTemplateSendPayload,
  templateSendPayloadToMessageParams,
} from './send-message';

describe('buildTemplateSendPayload', () => {
  it('prefers structured body + buttonParams', () => {
    expect(
      buildTemplateSendPayload({
        language: 'en',
        templateParams: ['legacy'],
        templateMessageParams: {
          body: ['Megha', 'CC1292', 'India Post', 'EK1'],
          buttonParams: { 0: 'AbCdEf' },
          headerText: 'Hi',
        },
      }),
    ).toEqual({
      language: 'en',
      body: ['Megha', 'CC1292', 'India Post', 'EK1'],
      buttonParams: { '0': 'AbCdEf' },
      headerText: 'Hi',
    });
  });

  it('falls back to legacy templateParams', () => {
    expect(
      buildTemplateSendPayload({
        language: null,
        templateParams: ['A', 'B'],
      }),
    ).toEqual({
      language: 'en_US',
      body: ['A', 'B'],
    });
  });
});

describe('templateSendPayloadToMessageParams', () => {
  it('restores numeric button indexes', () => {
    expect(
      templateSendPayloadToMessageParams({
        language: 'en',
        body: ['A'],
        buttonParams: { '0': 'x' },
      }),
    ).toEqual({
      body: ['A'],
      buttonParams: { 0: 'x' },
    });
  });
});
