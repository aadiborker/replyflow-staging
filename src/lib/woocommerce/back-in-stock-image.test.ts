import { describe, expect, it } from 'vitest';
import { backInStockImageUrl } from './back-in-stock-image';

describe('backInStockImageUrl', () => {
  it('extracts the image URL from the notifier webhook HTML', () => {
    expect(backInStockImageUrl('<img width="600" src="https://gramarajya.com/wp-content/uploads/product.jpg" srcset="other.jpg" />'))
      .toBe('https://gramarajya.com/wp-content/uploads/product.jpg');
  });

  it('accepts a plain URL and rejects non-web URLs', () => {
    expect(backInStockImageUrl('https://gramarajya.com/product.jpg')).toBe('https://gramarajya.com/product.jpg');
    expect(backInStockImageUrl('<img src="javascript:alert(1)">')).toBeNull();
  });
});
