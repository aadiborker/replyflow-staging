import { describe, expect, it } from 'vitest';

import {
  buttonParamsForCopyCode,
  buttonParamsForDynamicUrls,
  resolveTemplateButtonsForDisplay,
  urlButtonSuffix,
} from './template-url-button';

describe('urlButtonSuffix', () => {
  it('returns null for a static URL button', () => {
    expect(
      urlButtonSuffix('https://campcocart.com/cart', 'https://campcocart.com/x'),
    ).toBeNull();
  });

  it('strips the approved prefix when the checkout URL matches', () => {
    expect(
      urlButtonSuffix(
        'https://campcocart.com/{{1}}',
        'https://campcocart.com/767/checkouts/ac/abc/recover?key=1',
      ),
    ).toBe('767/checkouts/ac/abc/recover?key=1');
  });

  it('falls back to path+query when origins differ', () => {
    expect(
      urlButtonSuffix(
        'https://example.com/{{1}}',
        'https://campcocart.com/767/checkouts/ac/abc/recover?key=1&locale=en-IN',
      ),
    ).toBe('767/checkouts/ac/abc/recover?key=1&locale=en-IN');
  });
});

describe('buttonParamsForDynamicUrls', () => {
  it('keys params by button index and skips static / non-URL buttons', () => {
    expect(
      buttonParamsForDynamicUrls(
        [
          { type: 'QUICK_REPLY', text: 'Yes' },
          {
            type: 'URL',
            text: 'Go to cart',
            url: 'https://campcocart.com/{{1}}',
          },
          { type: 'URL', text: 'Home', url: 'https://campcocart.com/' },
        ],
        'https://campcocart.com/path/recover?key=z',
      ),
    ).toEqual({ 1: 'path/recover?key=z' });
  });

  it('returns empty when there is no checkout URL', () => {
    expect(
      buttonParamsForDynamicUrls(
        [{ type: 'URL', text: 'Go', url: 'https://x.com/{{1}}' }],
        '  ',
      ),
    ).toEqual({});
  });
});

describe('buttonParamsForCopyCode', () => {
  it('fills COPY_CODE indexes with the tracking number', () => {
    expect(
      buttonParamsForCopyCode(
        [
          { type: 'COPY_CODE', text: 'Copy tracking', example: 'SAMPLE' },
          {
            type: 'URL',
            text: 'Track',
            url: 'https://replyflow.thewebpeople.co/l/{{1}}',
          },
        ],
        'EK987654321IN',
      ),
    ).toEqual({ 0: 'EK987654321IN' });
  });

  it('skips URL-looking values', () => {
    expect(
      buttonParamsForCopyCode(
        [{ type: 'COPY_CODE', text: 'Copy', example: 'X' }],
        'https://example.com/t',
      ),
    ).toEqual({});
  });
});

describe('resolveTemplateButtonsForDisplay', () => {
  it('fills dynamic URL buttons from buttonParams', () => {
    expect(
      resolveTemplateButtonsForDisplay(
        [
          {
            type: 'URL',
            text: 'Go to cart',
            url: 'https://campcocart.com/{{1}}',
          },
        ],
        { 0: 'path/recover?key=z' },
      ),
    ).toEqual([
      {
        type: 'URL',
        text: 'Go to cart',
        url: 'https://campcocart.com/path/recover?key=z',
      },
    ]);
  });
});
