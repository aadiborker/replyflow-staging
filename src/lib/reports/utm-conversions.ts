import { campaignKey } from '@/lib/tracking/order-attribution';

export type UtmClickRow = {
  utm_campaign: string | null;
  utm_source: string | null;
  source_kind: string | null;
  click_count: number | null;
};

export type UtmOrderRow = {
  utm_campaign: string | null;
  utm_source: string | null;
  total_price: number | string | null;
  currency: string | null;
};

export type UtmConversionCampaign = {
  campaign: string;
  clicks: number;
  orders: number;
  revenue: number;
  currency: string | null;
  sources: string[];
};

export type UtmConversionReport = {
  total_clicks: number;
  total_orders: number;
  total_revenue: number;
  currency: string | null;
  campaigns: UtmConversionCampaign[];
};

function money(raw: number | string | null | undefined): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const n = Number(raw);
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

/** Campaigns we always surface so abandoned_cart etc. are visible before data lands. */
export const KNOWN_WHATSAPP_UTM_CAMPAIGNS = [
  'shop',
  'abandoned_cart',
  'payment_failed',
] as const;

/**
 * Join tracked-link clicks and attributed orders by utm_campaign.
 * Prefer WhatsApp-sourced rows when source is set; keep unknown campaigns.
 */
export function buildUtmConversionReport(
  links: UtmClickRow[],
  orders: UtmOrderRow[],
  options?: {
    /** Extra campaign names to show even with 0 clicks / 0 orders. */
    ensureCampaigns?: string[];
  },
): UtmConversionReport {
  type Acc = {
    clicks: number;
    orders: number;
    revenue: number;
    currencies: Map<string, number>;
    sources: Set<string>;
  };

  const byCampaign = new Map<string, Acc>();

  const ensure = (key: string): Acc => {
    let acc = byCampaign.get(key);
    if (!acc) {
      acc = {
        clicks: 0,
        orders: 0,
        revenue: 0,
        currencies: new Map(),
        sources: new Set(),
      };
      byCampaign.set(key, acc);
    }
    return acc;
  };

  for (const name of [
    ...KNOWN_WHATSAPP_UTM_CAMPAIGNS,
    ...(options?.ensureCampaigns ?? []),
  ]) {
    ensure(campaignKey(name));
  }

  for (const link of links) {
    const key = campaignKey(link.utm_campaign);
    const acc = ensure(key);
    acc.clicks += Number(link.click_count) || 0;
    if (link.source_kind?.trim()) acc.sources.add(link.source_kind.trim());
    if (link.utm_source?.trim()) acc.sources.add(link.utm_source.trim());
  }

  for (const order of orders) {
    const key = campaignKey(order.utm_campaign);
    const acc = ensure(key);
    acc.orders += 1;
    const amount = money(order.total_price);
    acc.revenue += amount;
    const cur = order.currency?.trim().toUpperCase();
    if (cur) {
      acc.currencies.set(cur, (acc.currencies.get(cur) ?? 0) + amount);
    }
    if (order.utm_source?.trim()) acc.sources.add(order.utm_source.trim());
  }

  const campaigns: UtmConversionCampaign[] = [...byCampaign.entries()]
    .map(([campaign, acc]) => {
      let currency: string | null = null;
      let best = -1;
      for (const [cur, amt] of acc.currencies) {
        if (amt > best) {
          best = amt;
          currency = cur;
        }
      }
      return {
        campaign,
        clicks: acc.clicks,
        orders: acc.orders,
        revenue: Math.round(acc.revenue * 100) / 100,
        currency,
        sources: [...acc.sources].sort(),
      };
    })
    .sort((a, b) => b.revenue - a.revenue || b.orders - a.orders || b.clicks - a.clicks);

  const total_clicks = campaigns.reduce((s, c) => s + c.clicks, 0);
  const total_orders = campaigns.reduce((s, c) => s + c.orders, 0);
  const total_revenue =
    Math.round(campaigns.reduce((s, c) => s + c.revenue, 0) * 100) / 100;

  const currencyVotes = new Map<string, number>();
  for (const c of campaigns) {
    if (c.currency) {
      currencyVotes.set(
        c.currency,
        (currencyVotes.get(c.currency) ?? 0) + c.revenue,
      );
    }
  }
  let currency: string | null = null;
  let bestCur = -1;
  for (const [cur, amt] of currencyVotes) {
    if (amt > bestCur) {
      bestCur = amt;
      currency = cur;
    }
  }

  return {
    total_clicks,
    total_orders,
    total_revenue,
    currency,
    campaigns,
  };
}
