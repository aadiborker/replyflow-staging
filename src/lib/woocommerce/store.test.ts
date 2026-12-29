import { describe, expect, it } from 'vitest';

import { normalizeStoreUrl, storeUrlsMatch } from './store';

describe('normalizeStoreUrl', () => {
  it('adds https and strips path/trailing slash', () => {
    expect(normalizeStoreUrl('shop.example.com/path/')).toBe(
      'https://shop.example.com',
    );
    expect(normalizeStoreUrl('https://shop.example.com/')).toBe(
      'https://shop.example.com',
    );
  });

  it('rejects empty input', () => {
    expect(normalizeStoreUrl('')).toBeNull();
    expect(normalizeStoreUrl('   ')).toBeNull();
  });
});

describe('storeUrlsMatch', () => {
  it('matches equivalent URLs', () => {
    expect(
      storeUrlsMatch('https://shop.example.com/', 'shop.example.com'),
    ).toBe(true);
  });
});
