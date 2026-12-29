import { describe, expect, it } from 'vitest';
import {
  parseBroadcastCsv,
  parseContactCsv,
  parseTagCell,
} from './parse-contact-csv';

describe('parseTagCell', () => {
  it('splits comma-separated tags and trims whitespace', () => {
    expect(parseTagCell(' VIP , Lead ,  ')).toEqual(['VIP', 'Lead']);
  });

  it('splits semicolon-separated tags', () => {
    expect(parseTagCell('VIP; Lead; Customer')).toEqual([
      'VIP',
      'Lead',
      'Customer',
    ]);
  });

  it('de-dupes case-insensitively', () => {
    expect(parseTagCell('vip, VIP, Lead')).toEqual(['vip', 'Lead']);
  });

  it('returns empty for blank values', () => {
    expect(parseTagCell('')).toEqual([]);
    expect(parseTagCell(undefined)).toEqual([]);
  });
});

describe('parseContactCsv', () => {
  it('parses optional tags column', () => {
    const csv = `phone,name,tags
+15551234567,Alice,"VIP, Lead"
+15559876543,Bob,Customer`;

    expect(parseContactCsv(csv)).toEqual({
      hasTagsColumn: true,
      hasCompanyColumn: false,
      dataLineCount: 2,
      blankPhoneCount: 0,
      blankPhoneSamples: [],
      rows: [
        {
          phone: '+15551234567',
          name: 'Alice',
          email: undefined,
          company: undefined,
          tagNames: ['VIP', 'Lead'],
        },
        {
          phone: '+15559876543',
          name: 'Bob',
          email: undefined,
          company: undefined,
          tagNames: ['Customer'],
        },
      ],
    });
  });

  it('returns empty tagNames when tags column is absent', () => {
    const csv = `phone,name
+15551234567,Alice`;

    expect(parseContactCsv(csv)).toEqual({
      hasTagsColumn: false,
      hasCompanyColumn: false,
      dataLineCount: 1,
      blankPhoneCount: 0,
      blankPhoneSamples: [],
      rows: [
        {
          phone: '+15551234567',
          name: 'Alice',
          email: undefined,
          company: undefined,
          tagNames: [],
        },
      ],
    });
  });

  it('counts blank phone rows separately', () => {
    const csv = `name,phone
Alice,
Bob,15551234567
,`;

    const result = parseContactCsv(csv);
    expect(result.rows).toHaveLength(1);
    expect(result.blankPhoneCount).toBe(2);
    expect(result.dataLineCount).toBe(3);
    expect(result.blankPhoneSamples).toContain('Alice');
  });

  it('parses tab-separated Word table dumps', () => {
    const tsv = `phone\tname\temail\ttags
+15551234567\tAlice\ta@example.com\tVIP
+15559876543\tBob\t\tCustomer`;

    expect(parseContactCsv(tsv)).toEqual({
      hasTagsColumn: true,
      hasCompanyColumn: false,
      dataLineCount: 2,
      blankPhoneCount: 0,
      blankPhoneSamples: [],
      rows: [
        {
          phone: '+15551234567',
          name: 'Alice',
          email: 'a@example.com',
          company: undefined,
          tagNames: ['VIP'],
        },
        {
          phone: '+15559876543',
          name: 'Bob',
          email: undefined,
          company: undefined,
          tagNames: ['Customer'],
        },
      ],
    });
  });
});

describe('parseBroadcastCsv', () => {
  it('reads phone and optional name from a headered file', () => {
    const csv = `phone,name
+919876543210,Aadi
919812345678,`;
    expect(parseBroadcastCsv(csv).rows).toEqual([
      { phone: '+919876543210', name: 'Aadi' },
      { phone: '919812345678', name: undefined },
    ]);
  });

  it('treats a bare list of numbers as phones', () => {
    const csv = `9876543210
91 98123 45678`;
    expect(parseBroadcastCsv(csv).rows.map((row) => row.phone)).toEqual([
      '9876543210',
      '91 98123 45678',
    ]);
  });

  it('skips a non-phone first row as a header', () => {
    const csv = `mobile,name
9876543210,Aadi`;
    expect(parseBroadcastCsv(csv).rows).toEqual([
      { phone: '9876543210', name: 'Aadi' },
    ]);
  });
});
