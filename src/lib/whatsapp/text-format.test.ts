import { describe, expect, it } from 'vitest';
import { parseWhatsAppText, stripWhatsAppFormatting } from './text-format';

describe('parseWhatsAppText', () => {
  it('marks *text* as bold', () => {
    expect(parseWhatsAppText('Hello *CAMPCO* fans')).toEqual([
      { type: 'text', value: 'Hello ' },
      { type: 'bold', children: [{ type: 'text', value: 'CAMPCO' }] },
      { type: 'text', value: ' fans' },
    ]);
  });

  it('allows punctuation just inside the closing marker', () => {
    expect(stripWhatsAppFormatting('*Top 4 Winners!*')).toBe('Top 4 Winners!');
    expect(parseWhatsAppText('*Top 4 Winners!*')[0]).toMatchObject({
      type: 'bold',
    });
  });

  it('leaves unmatched or spaced markers as literal text', () => {
    expect(stripWhatsAppFormatting('Price * 100 *')).toBe('Price * 100 *');
    expect(parseWhatsAppText('See *this')).toEqual([
      { type: 'text', value: 'See *this' },
    ]);
  });

  it('supports italic, strike, and monospace', () => {
    expect(stripWhatsAppFormatting('_hi_ ~bye~ ```code```')).toBe('hi bye code');
  });

  it('formats the CAMPCO contest phrases used in broadcasts', () => {
    const body =
      'part of the *CAMPCO Calpa Kitchen Star Contest!*\n\nreceive a *Certificate of Participation along with a special gift voucher.*\n\nfeaturing our *Top 4 Winners!* Stay';
    expect(stripWhatsAppFormatting(body)).toBe(
      'part of the CAMPCO Calpa Kitchen Star Contest!\n\nreceive a Certificate of Participation along with a special gift voucher.\n\nfeaturing our Top 4 Winners! Stay',
    );
  });

  it('nests italic inside bold', () => {
    const tree = parseWhatsAppText('*_both_*');
    expect(tree).toEqual([
      {
        type: 'bold',
        children: [
          { type: 'italic', children: [{ type: 'text', value: 'both' }] },
        ],
      },
    ]);
  });
});
