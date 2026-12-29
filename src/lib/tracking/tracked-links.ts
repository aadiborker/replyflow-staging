/**
 * First-party click tracking for WhatsApp URL / carousel CTAs.
 *
 * Meta never webhooks those taps, so we wrap destinations behind
 * `/l/{code}` on our site, count hits, then 302 to the real URL
 * (which already carries UTM query params).
 */

import { randomBytes } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

import { siteUrl } from '@/lib/site';

export type TrackedLinkSourceKind =
  | 'flow_carousel'
  | 'abandoned_cart'
  | 'order_shipped'
  | 'payment_failed'
  | 'other';

export type FlowNodeLike = {
  node_key: string;
  node_type: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  config: any;
};

function newLinkCode(): string {
  return randomBytes(6).toString('base64url');
}

function utmFromUrl(raw: string): {
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
} {
  try {
    const u = new URL(raw);
    return {
      utm_source: u.searchParams.get('utm_source'),
      utm_medium: u.searchParams.get('utm_medium'),
      utm_campaign: u.searchParams.get('utm_campaign'),
      utm_content: u.searchParams.get('utm_content'),
    };
  } catch {
    return {
      utm_source: null,
      utm_medium: null,
      utm_campaign: null,
      utm_content: null,
    };
  }
}

function cardLabel(body: string | undefined, fallback: string): string {
  const line = (body ?? '').split('\n')[0]?.trim();
  return line || fallback;
}

/**
 * Prefer an explicit bare tracking ID; otherwise pull common query
 * params from carrier / India Post tracker URLs.
 */
export function resolveDisplayCode(
  destinationUrl: string,
  stored?: string | null,
): string | null {
  const explicit = stored?.trim();
  if (explicit && !/^https?:\/\//i.test(explicit)) return explicit;
  try {
    const u = new URL(destinationUrl);
    for (const key of [
      'consignmentnumber',
      'consignment',
      'tracking_number',
      'trackingNumber',
      'track',
    ]) {
      const v = u.searchParams.get(key)?.trim();
      if (v && !/^https?:\/\//i.test(v)) return v;
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function shouldShowTrackLandingPage(params: {
  sourceKind: string | null | undefined;
  displayCode: string | null;
}): boolean {
  return (
    params.sourceKind === 'order_shipped' && Boolean(params.displayCode?.trim())
  );
}

export async function createTrackedOutboundLink(
  db: SupabaseClient,
  params: {
    accountId: string;
    destinationUrl: string;
    label?: string | null;
    sourceKind?: TrackedLinkSourceKind;
    flowId?: string | null;
    /** Bare tracking / consignment ID for the public copy landing page. */
    displayCode?: string | null;
  },
): Promise<{ code: string; trackedUrl: string; id: string }> {
  const utm = utmFromUrl(params.destinationUrl);
  const displayCode = params.displayCode?.trim() || null;
  let code = newLinkCode();
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data, error } = await db
      .from('tracked_outbound_links')
      .insert({
        account_id: params.accountId,
        code,
        label: params.label ?? null,
        destination_url: params.destinationUrl,
        display_code: displayCode,
        utm_source: utm.utm_source,
        utm_medium: utm.utm_medium,
        utm_campaign: utm.utm_campaign,
        utm_content: utm.utm_content,
        source_kind: params.sourceKind ?? 'flow_carousel',
        flow_id: params.flowId ?? null,
      })
      .select('id, code')
      .single();
    if (!error && data) {
      return {
        id: data.id as string,
        code: data.code as string,
        trackedUrl: siteUrl(`/l/${data.code}`),
      };
    }
    // Unique violation → retry with a new code.
    code = newLinkCode();
  }
  throw new Error('Failed to allocate tracked link code');
}

async function trackHttpsUrl(
  db: SupabaseClient,
  params: {
    accountId: string;
    flowId: string;
    dest: string;
    label: string;
    sourceKind: TrackedLinkSourceKind;
  },
): Promise<string> {
  const dest = params.dest.trim();
  if (!dest || !/^https?:\/\//i.test(dest) || dest.includes('/l/')) {
    return dest;
  }
  const tracked = await createTrackedOutboundLink(db, {
    accountId: params.accountId,
    destinationUrl: dest,
    label: params.label,
    sourceKind: params.sourceKind,
    flowId: params.flowId,
  });
  return tracked.trackedUrl;
}

/**
 * Replace carousel `button_url` and send_message `buy_url` values with
 * `/l/{code}` tracked URLs. Destinations keep UTM query strings.
 */
export async function rewriteFlowNodesWithTrackedLinks(
  db: SupabaseClient,
  params: {
    accountId: string;
    flowId: string;
    nodes: FlowNodeLike[];
  },
): Promise<FlowNodeLike[]> {
  const out: FlowNodeLike[] = [];

  for (const node of params.nodes) {
    if (node.node_type === 'send_carousel') {
      const cards = Array.isArray(node.config?.cards)
        ? [...node.config.cards]
        : [];
      const nextCards = [];
      for (const card of cards) {
        const dest =
          typeof card?.button_url === 'string' ? card.button_url.trim() : '';
        if (!dest) {
          nextCards.push(card);
          continue;
        }
        const button_url = await trackHttpsUrl(db, {
          accountId: params.accountId,
          flowId: params.flowId,
          dest,
          label: cardLabel(
            typeof card.body === 'string' ? card.body : undefined,
            typeof card.button_label === 'string' ? card.button_label : 'Buy',
          ),
          sourceKind: 'flow_carousel',
        });
        nextCards.push({ ...card, button_url });
      }
      out.push({
        ...node,
        config: { ...node.config, cards: nextCards },
      });
      continue;
    }

    if (node.node_type === 'send_message') {
      const dest =
        typeof node.config?.buy_url === 'string'
          ? node.config.buy_url.trim()
          : '';
      if (!dest) {
        out.push(node);
        continue;
      }
      const buy_url = await trackHttpsUrl(db, {
        accountId: params.accountId,
        flowId: params.flowId,
        dest,
        label:
          typeof node.config?.text === 'string'
            ? cardLabel(node.config.text, 'See all online')
            : 'See all online',
        sourceKind: 'other',
      });
      out.push({
        ...node,
        config: { ...node.config, buy_url },
      });
      continue;
    }

    out.push(node);
  }

  return out;
}

export type TrackedLinkClickResult = {
  destinationUrl: string;
  sourceKind: string | null;
  displayCode: string | null;
  label: string | null;
};

export async function recordTrackedLinkClick(
  db: SupabaseClient,
  params: {
    code: string;
    userAgent?: string | null;
    referer?: string | null;
  },
): Promise<TrackedLinkClickResult | null> {
  const { data: link, error } = await db
    .from('tracked_outbound_links')
    .select(
      'id, account_id, destination_url, click_count, source_kind, display_code, label',
    )
    .eq('code', params.code)
    .maybeSingle();
  if (error || !link) return null;

  const now = new Date().toISOString();
  await db.from('tracked_outbound_link_clicks').insert({
    link_id: link.id,
    account_id: link.account_id,
    user_agent: params.userAgent ?? null,
    referer: params.referer ?? null,
    clicked_at: now,
  });
  await db
    .from('tracked_outbound_links')
    .update({
      click_count: (link.click_count as number) + 1,
      updated_at: now,
    })
    .eq('id', link.id);

  const destinationUrl = link.destination_url as string;
  return {
    destinationUrl,
    sourceKind: (link.source_kind as string) ?? null,
    displayCode: resolveDisplayCode(
      destinationUrl,
      (link.display_code as string | null) ?? null,
    ),
    label: (link.label as string | null) ?? null,
  };
}
