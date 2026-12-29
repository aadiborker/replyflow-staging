import { campaignKey } from '@/lib/tracking/order-attribution';

export type CommerceChannelId =
  | 'shop'
  | 'abandoned_cart'
  | 'payment_failed'
  | 'other';

export const COMMERCE_CHANNEL_IDS: CommerceChannelId[] = [
  'shop',
  'abandoned_cart',
  'payment_failed',
  'other',
];

/** Primary channels always shown in the All tab (even at zero). */
export const PRIMARY_COMMERCE_CHANNELS: CommerceChannelId[] = [
  'shop',
  'abandoned_cart',
  'payment_failed',
];

export type CommerceClickRow = {
  utm_campaign: string | null;
  utm_source: string | null;
  utm_content: string | null;
  label: string | null;
  source_kind: string | null;
  click_count: number | null;
};

export type CommerceOrderRow = {
  utm_campaign: string | null;
  utm_source: string | null;
  utm_content: string | null;
  total_price: number | string | null;
  currency: string | null;
};

export type CommerceChannelSummary = {
  id: CommerceChannelId;
  clicks: number;
  orders: number;
  revenue: number;
  currency: string | null;
};

export type CommerceDetailRow = {
  channel: CommerceChannelId;
  key: string;
  label: string;
  clicks: number;
  orders: number;
  revenue: number;
  currency: string | null;
};

export type CommerceChannelReport = {
  total_clicks: number;
  total_orders: number;
  total_revenue: number;
  currency: string | null;
  channels: CommerceChannelSummary[];
  /** Product / content rows (mainly shop); empty for channels with no content split. */
  details: CommerceDetailRow[];
};

function money(raw: number | string | null | undefined): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const n = Number(raw);
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

function pickCurrency(votes: Map<string, number>): string | null {
  let currency: string | null = null;
  let best = -1;
  for (const [cur, amt] of votes) {
    if (amt > best) {
      best = amt;
      currency = cur;
    }
  }
  return currency;
}

/**
 * Map link/order metadata → commerce channel.
 * Prefer source_kind (how the WhatsApp CTA was created); fall back to utm_campaign.
 */
export function resolveCommerceChannel(
  utmCampaign: string | null | undefined,
  sourceKind: string | null | undefined,
): CommerceChannelId {
  const kind = sourceKind?.trim();
  if (kind === 'abandoned_cart') return 'abandoned_cart';
  if (kind === 'payment_failed') return 'payment_failed';
  if (kind === 'flow_carousel') return 'shop';

  const camp = campaignKey(utmCampaign).toLowerCase();
  if (camp === 'abandoned_cart') return 'abandoned_cart';
  if (camp === 'payment_failed') return 'payment_failed';
  if (camp === 'shop' || camp.endsWith('_shop') || camp.includes('shop')) {
    return 'shop';
  }
  return 'other';
}

function detailKey(content: string | null, label: string | null): string {
  const c = content?.trim();
  if (c) return c;
  const l = label?.trim();
  if (l) return l;
  return '(link)';
}

function detailLabel(content: string | null, label: string | null): string {
  const l = label?.trim();
  if (l) return l;
  const c = content?.trim();
  if (c) return c;
  return '(link)';
}

type Acc = {
  clicks: number;
  orders: number;
  revenue: number;
  currencies: Map<string, number>;
};

function emptyAcc(): Acc {
  return {
    clicks: 0,
    orders: 0,
    revenue: 0,
    currencies: new Map(),
  };
}

function addMoney(acc: Acc, amount: number, currency: string | null) {
  acc.revenue += amount;
  const cur = currency?.trim().toUpperCase();
  if (cur) {
    acc.currencies.set(cur, (acc.currencies.get(cur) ?? 0) + amount);
  }
}

function toSummary(
  id: CommerceChannelId,
  acc: Acc,
): CommerceChannelSummary {
  return {
    id,
    clicks: acc.clicks,
    orders: acc.orders,
    revenue: Math.round(acc.revenue * 100) / 100,
    currency: pickCurrency(acc.currencies),
  };
}

/**
 * Build channel summaries + product/content detail rows for WhatsApp commerce.
 */
export function buildCommerceChannelReport(
  clicks: CommerceClickRow[],
  orders: CommerceOrderRow[],
): CommerceChannelReport {
  const byChannel = new Map<CommerceChannelId, Acc>();
  const byDetail = new Map<string, Acc & { channel: CommerceChannelId; label: string }>();

  const channelAcc = (id: CommerceChannelId): Acc => {
    let acc = byChannel.get(id);
    if (!acc) {
      acc = emptyAcc();
      byChannel.set(id, acc);
    }
    return acc;
  };

  for (const id of PRIMARY_COMMERCE_CHANNELS) {
    channelAcc(id);
  }

  for (const click of clicks) {
    const channel = resolveCommerceChannel(
      click.utm_campaign,
      click.source_kind,
    );
    const n = Number(click.click_count) || 0;
    channelAcc(channel).clicks += n;

    const key = detailKey(click.utm_content, click.label);
    const mapKey = `${channel}::${key}`;
    let detail = byDetail.get(mapKey);
    if (!detail) {
      detail = {
        ...emptyAcc(),
        channel,
        label: detailLabel(click.utm_content, click.label),
      };
      byDetail.set(mapKey, detail);
    }
    detail.clicks += n;
  }

  for (const order of orders) {
    const channel = resolveCommerceChannel(order.utm_campaign, null);
    const amount = money(order.total_price);
    const acc = channelAcc(channel);
    acc.orders += 1;
    addMoney(acc, amount, order.currency);

    const content = order.utm_content?.trim();
    if (content) {
      const mapKey = `${channel}::${content}`;
      let detail = byDetail.get(mapKey);
      if (!detail) {
        detail = {
          ...emptyAcc(),
          channel,
          label: content,
        };
        byDetail.set(mapKey, detail);
      }
      detail.orders += 1;
      addMoney(detail, amount, order.currency);
    }
  }

  const channels: CommerceChannelSummary[] = COMMERCE_CHANNEL_IDS.map((id) =>
    toSummary(id, channelAcc(id)),
  ).filter(
    (row) =>
      PRIMARY_COMMERCE_CHANNELS.includes(row.id) ||
      row.clicks > 0 ||
      row.orders > 0,
  );

  const details: CommerceDetailRow[] = [...byDetail.entries()]
    .map(([mapKey, acc]) => {
      const key = mapKey.slice(acc.channel.length + 2);
      return {
        channel: acc.channel,
        key,
        label: acc.label,
        clicks: acc.clicks,
        orders: acc.orders,
        revenue: Math.round(acc.revenue * 100) / 100,
        currency: pickCurrency(acc.currencies),
      };
    })
    .sort(
      (a, b) =>
        b.clicks - a.clicks ||
        b.revenue - a.revenue ||
        b.orders - a.orders ||
        a.label.localeCompare(b.label),
    );

  const total_clicks = channels.reduce((s, c) => s + c.clicks, 0);
  const total_orders = channels.reduce((s, c) => s + c.orders, 0);
  const total_revenue =
    Math.round(channels.reduce((s, c) => s + c.revenue, 0) * 100) / 100;

  const currencyVotes = new Map<string, number>();
  for (const c of channels) {
    if (c.currency) {
      currencyVotes.set(
        c.currency,
        (currencyVotes.get(c.currency) ?? 0) + c.revenue,
      );
    }
  }

  return {
    total_clicks,
    total_orders,
    total_revenue,
    currency: pickCurrency(currencyVotes),
    channels,
    details,
  };
}
