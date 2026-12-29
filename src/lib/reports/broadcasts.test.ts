import { describe, it, expect } from 'vitest';
import {
  allFilters,
  istRange,
  summarize,
  table,
  slicePage,
  spreadsheetText,
  type Campaign,
} from './broadcasts';
const campaign: Campaign = {
  id: 'first',
  name: 'Launch',
  launch: '2026-12-15T14:00:00',
  template_name: 'sale',
  status: 'sent',
  total_recipients: 10,
  segments: [
    {
      sender: '1',
      recipients: 10,
      sent: 7,
      delivered: 6,
      reads: 4,
      replies: 3,
      failed: 3,
      recovered: 1,
      errors: { '131026': 2, '131049': 1 },
      buttons: { Buy: 2 },
    },
  ],
};
describe('broadcast reporting', () => {
  it('uses IST day boundaries for presets', () => {
    const now = Date.parse('2026-12-31T18:31:00Z');
    expect(istRange(0, now)).toEqual({ from: '2026-12-31', to: '2026-12-31' });
    expect(istRange(7, now)).toEqual({ from: '2026-12-26', to: '2027-01-01' });
  });
  it('groups Monday weeks, separates failure eligibility and counts button recipients', () => {
    const summary = summarize([campaign], allFilters, 'Week', 'Latest');
    expect(summary.periods[0].name).toBe('2026-12-14');
    expect(summary.total).toMatchObject({
      sent: 7,
      delivered: 6,
      replies: 3,
      retryable: 1,
      buttons: 2,
      recovered: 1,
    });
    expect(table(summary, 'Quick replies').row(0).cells).toEqual([
      'Buy',
      '2',
      '33.3%',
    ]);
    expect(table(summary, 'Failures').row(0).cells.at(-1)).toBe('No');
  });
  it('uses weighted rates and filters sender segments without counting campaigns twice', () => {
    const second = {
      ...campaign.segments[0],
      sender: '2',
      delivered: 3,
      replies: 0,
      buttons: null,
    };
    const mixed = { ...campaign, segments: [...campaign.segments, second] };
    const full = summarize([mixed], allFilters, 'Month', 'Reply rate');
    expect(full.total.campaigns).toBe(1);
    expect(table(full, 'Templates').row(0).cells).toContain('33.3%');
    const filtered = summarize(
      [mixed],
      { ...allFilters, sender: '2' },
      'Month',
      'Latest'
    );
    expect(filtered.total).toMatchObject({ delivered: 3, replies: 0 });
  });
  it('caps the browser payload while preserving full totals and page boundaries', () => {
    const campaigns = Array.from({ length: 2500 }, (_, i) => ({
      ...campaign,
      id: String(i),
      template_name: 't' + i,
      launch: new Date(Date.UTC(2026, 11, 15 - i)).toISOString().slice(0, 19),
    }));
    const data = { campaigns, hours: 72 };
    const summary = summarize(campaigns, allFilters, 'Day', 'Latest');
    const page = slicePage(data, summary, 'Campaigns', 2, 0);
    expect(page.total.recipients).toBe(25000);
    expect(page.rows).toHaveLength(20);
    expect(page.rows[0].id).toBe('20');
    expect(page.trend).toHaveLength(30);
    expect(page.templates).toHaveLength(100);
    expect(JSON.stringify(page).length).toBeLessThan(25000);
    expect(table(summary, 'Campaigns').count).toBe(2500);
  });
  it('escapes spreadsheet formulas and handles empty results', () => {
    expect(spreadsheetText(' =123')).toBe("' =123");
    const summary = summarize([], allFilters, 'Day', 'Latest');
    expect(
      slicePage({ campaigns: [], hours: 72 }, summary, 'Campaigns', 1, 1).rows
    ).toEqual([]);
  });
});
