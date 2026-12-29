import { describe, expect, it } from 'vitest';

import { parseMultipartFormData } from './multipart';

describe('Cart Abandonment multipart parse', () => {
  it('extracts first_name and checkout_url from gecko form body', () => {
    const boundary = '----geckoformboundarya7095d648a834f92f727c92b33ff3b2b';
    const contentType = `multipart/form-data; boundary=${boundary}`;
    const body = [
      `--${boundary}`,
      'Content-Disposition: form-data; name="first_name"',
      '',
      'Grama',
      `--${boundary}`,
      'Content-Disposition: form-data; name="checkout_url"',
      '',
      'https://gramarajya.com/checkout/?wcf_ac_token=abc',
      `--${boundary}--`,
      '',
    ].join('\r\n');

    const parsed = parseMultipartFormData(body, contentType);
    expect(parsed.first_name).toBe('Grama');
    expect(parsed.checkout_url).toBe(
      'https://gramarajya.com/checkout/?wcf_ac_token=abc',
    );
  });
});
