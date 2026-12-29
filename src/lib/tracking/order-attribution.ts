/**
 * Extract UTM + order value from Shopify / WooCommerce payloads and
 * upsert into `attributed_orders` for the UTM conversion report.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

export type ParsedUtm = {
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
};

export type OrderAttributionInput = {
  accountId: string;
  platform: 'shopify' | 'woocommerce';
  storeKey: string;
  externalOrderId: string;
  orderNumber: string | null;
  currency: string | null;
  totalPrice: number;
  utm: ParsedUtm;
  landingSite: string | null;
  customerPhone: string | null;
  customerEmail: string | null;
  orderedAt: string | null;
};

const EMPTY_UTM: ParsedUtm = {
  utm_source: null,
  utm_medium: null,
  utm_campaign: null,
  utm_content: null,
};

/** Pull utm_* from a full URL, path+query, or bare query string. */
export function parseUtmFromUrl(raw: string | null | undefined): ParsedUtm {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return { ...EMPTY_UTM };

  const candidates: string[] = [];
  if (/^https?:\/\//i.test(s)) {
    candidates.push(s);
  } else if (s.startsWith('?') || s.includes('=')) {
    candidates.push(`https://example.invalid/${s.replace(/^\//, '')}`);
    if (!s.startsWith('?') && !s.startsWith('/')) {
      candidates.push(`https://example.invalid/?${s}`);
    }
  } else {
    candidates.push(`https://example.invalid${s.startsWith('/') ? s : `/${s}`}`);
  }

  for (const candidate of candidates) {
    try {
      const u = new URL(candidate);
      const utm: ParsedUtm = {
        utm_source: u.searchParams.get('utm_source'),
        utm_medium: u.searchParams.get('utm_medium'),
        utm_campaign: u.searchParams.get('utm_campaign'),
        utm_content: u.searchParams.get('utm_content'),
      };
      if (hasAnyUtm(utm)) return utm;
    } catch {
      // try next
    }
  }
  return { ...EMPTY_UTM };
}

export function hasAnyUtm(utm: ParsedUtm): boolean {
  return Boolean(
    utm.utm_source || utm.utm_medium || utm.utm_campaign || utm.utm_content,
  );
}

function firstNonEmpty(
  ...vals: Array<string | null | undefined>
): string | null {
  for (const v of vals) {
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return null;
}

function mergeUtm(...parts: ParsedUtm[]): ParsedUtm {
  return {
    utm_source: firstNonEmpty(...parts.map((p) => p.utm_source)),
    utm_medium: firstNonEmpty(...parts.map((p) => p.utm_medium)),
    utm_campaign: firstNonEmpty(...parts.map((p) => p.utm_campaign)),
    utm_content: firstNonEmpty(...parts.map((p) => p.utm_content)),
  };
}

function metaMap(order: Record<string, unknown>): Map<string, string> {
  const out = new Map<string, string>();
  const meta = order.meta_data;
  if (!Array.isArray(meta)) return out;
  for (const row of meta) {
    if (!row || typeof row !== 'object') continue;
    const key = (row as { key?: unknown }).key;
    const value = (row as { value?: unknown }).value;
    if (typeof key !== 'string' || !key) continue;
    if (typeof value === 'string' && value.trim()) {
      out.set(key, value.trim());
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      out.set(key, String(value));
    }
  }
  return out;
}

function noteAttributeUtm(order: Record<string, unknown>): ParsedUtm {
  const notes = order.note_attributes;
  if (!Array.isArray(notes)) return { ...EMPTY_UTM };
  const map = new Map<string, string>();
  for (const row of notes) {
    if (!row || typeof row !== 'object') continue;
    const name = (row as { name?: unknown }).name;
    const value = (row as { value?: unknown }).value;
    if (typeof name === 'string' && typeof value === 'string' && value.trim()) {
      map.set(name.toLowerCase(), value.trim());
    }
  }
  return {
    utm_source: map.get('utm_source') ?? null,
    utm_medium: map.get('utm_medium') ?? null,
    utm_campaign: map.get('utm_campaign') ?? null,
    utm_content: map.get('utm_content') ?? null,
  };
}

function parseMoney(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const n = Number(raw);
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

/**
 * Shopify Admin REST order webhook body → attribution fields.
 * Prefer landing_site query UTMs (set when customer opens our WhatsApp links).
 */
export function extractShopifyOrderAttribution(
  order: Record<string, unknown>,
): Omit<OrderAttributionInput, 'accountId' | 'platform' | 'storeKey'> | null {
  const externalOrderId =
    order.id != null
      ? String(order.id)
      : typeof order.name === 'string'
        ? order.name
        : null;
  if (!externalOrderId) return null;

  const landingSite =
    typeof order.landing_site === 'string' ? order.landing_site.trim() : null;
  const referringSite =
    typeof order.referring_site === 'string'
      ? order.referring_site.trim()
      : null;

  const utm = mergeUtm(
    parseUtmFromUrl(landingSite),
    parseUtmFromUrl(referringSite),
    noteAttributeUtm(order),
  );
  if (!hasAnyUtm(utm)) return null;

  const orderNumber =
    typeof order.name === 'string' && order.name.trim()
      ? order.name.trim()
      : typeof order.order_number === 'number'
        ? String(order.order_number)
        : typeof order.order_number === 'string'
          ? order.order_number.trim()
          : null;

  const phone =
    typeof (order.shipping_address as { phone?: unknown } | undefined)?.phone ===
    'string'
      ? ((order.shipping_address as { phone: string }).phone || '').trim() ||
        null
      : typeof (order.billing_address as { phone?: unknown } | undefined)
            ?.phone === 'string'
        ? ((order.billing_address as { phone: string }).phone || '').trim() ||
          null
        : null;

  const email =
    typeof order.email === 'string' && order.email.trim()
      ? order.email.trim()
      : typeof order.contact_email === 'string' && order.contact_email.trim()
        ? order.contact_email.trim()
        : null;

  const orderedAt =
    typeof order.created_at === 'string' && order.created_at.trim()
      ? order.created_at.trim()
      : null;

  return {
    externalOrderId,
    orderNumber,
    currency:
      typeof order.currency === 'string' && order.currency.trim()
        ? order.currency.trim().toUpperCase()
        : null,
    totalPrice: parseMoney(order.current_total_price ?? order.total_price),
    utm,
    landingSite: firstNonEmpty(landingSite, referringSite),
    customerPhone: phone,
    customerEmail: email,
    orderedAt,
  };
}

/**
 * WooCommerce order webhook → attribution (Woo order attribution meta).
 */
export function extractWooOrderAttribution(
  order: Record<string, unknown>,
): Omit<OrderAttributionInput, 'accountId' | 'platform' | 'storeKey'> | null {
  const externalOrderId = order.id != null ? String(order.id) : null;
  if (!externalOrderId) return null;

  const meta = metaMap(order);
  const utm = mergeUtm(
    {
      utm_source: meta.get('_wc_order_attribution_utm_source') ?? null,
      utm_medium: meta.get('_wc_order_attribution_utm_medium') ?? null,
      utm_campaign: meta.get('_wc_order_attribution_utm_campaign') ?? null,
      utm_content: meta.get('_wc_order_attribution_utm_content') ?? null,
    },
    parseUtmFromUrl(meta.get('_wc_order_attribution_session_entry')),
    parseUtmFromUrl(meta.get('_wc_order_attribution_referrer')),
  );
  if (!hasAnyUtm(utm)) return null;

  const orderNumber =
    typeof order.number === 'string' && order.number.trim()
      ? order.number.trim()
      : typeof order.order_key === 'string'
        ? order.order_key
        : externalOrderId;

  const billing = order.billing as { phone?: string; email?: string } | undefined;
  const phone =
    typeof billing?.phone === 'string' && billing.phone.trim()
      ? billing.phone.trim()
      : null;
  const email =
    typeof billing?.email === 'string' && billing.email.trim()
      ? billing.email.trim()
      : typeof order.billing_email === 'string'
        ? order.billing_email.trim()
        : null;

  const orderedAt =
    typeof order.date_created_gmt === 'string' && order.date_created_gmt.trim()
      ? `${order.date_created_gmt.trim().replace(' ', 'T')}Z`
      : typeof order.date_created === 'string' && order.date_created.trim()
        ? order.date_created.trim()
        : null;

  return {
    externalOrderId,
    orderNumber,
    currency:
      typeof order.currency === 'string' && order.currency.trim()
        ? order.currency.trim().toUpperCase()
        : null,
    totalPrice: parseMoney(order.total),
    utm,
    landingSite:
      meta.get('_wc_order_attribution_session_entry') ??
      meta.get('_wc_order_attribution_referrer') ??
      null,
    customerPhone: phone,
    customerEmail: email,
    orderedAt,
  };
}

export async function upsertAttributedOrder(
  db: SupabaseClient,
  input: OrderAttributionInput,
): Promise<{ saved: boolean }> {
  if (!hasAnyUtm(input.utm)) return { saved: false };

  const row = {
    account_id: input.accountId,
    platform: input.platform,
    store_key: input.storeKey,
    external_order_id: input.externalOrderId,
    order_number: input.orderNumber,
    currency: input.currency,
    total_price: input.totalPrice,
    utm_source: input.utm.utm_source,
    utm_medium: input.utm.utm_medium,
    utm_campaign: input.utm.utm_campaign,
    utm_content: input.utm.utm_content,
    landing_site: input.landingSite,
    customer_phone: input.customerPhone,
    customer_email: input.customerEmail,
    ordered_at: input.orderedAt || new Date().toISOString(),
  };

  const { error } = await db.from('attributed_orders').upsert(row, {
    onConflict: 'account_id,platform,store_key,external_order_id',
  });

  if (error) {
    console.error('[attributed_orders] upsert failed:', error.message);
    return { saved: false };
  }
  return { saved: true };
}

export async function recordShopifyOrderAttribution(
  db: SupabaseClient,
  params: {
    accountId: string;
    shopDomain: string;
    payload: Record<string, unknown>;
  },
): Promise<{ saved: boolean }> {
  const extracted = extractShopifyOrderAttribution(params.payload);
  if (!extracted) return { saved: false };
  return upsertAttributedOrder(db, {
    accountId: params.accountId,
    platform: 'shopify',
    storeKey: params.shopDomain,
    ...extracted,
  });
}

export async function recordWooOrderAttribution(
  db: SupabaseClient,
  params: {
    accountId: string;
    storeUrl: string;
    payload: Record<string, unknown>;
  },
): Promise<{ saved: boolean }> {
  const extracted = extractWooOrderAttribution(params.payload);
  if (!extracted) return { saved: false };
  return upsertAttributedOrder(db, {
    accountId: params.accountId,
    platform: 'woocommerce',
    storeKey: params.storeUrl,
    ...extracted,
  });
}

/** Campaign key for grouping (empty → "(none)"). */
export function campaignKey(utmCampaign: string | null | undefined): string {
  const c = utmCampaign?.trim();
  return c || '(none)';
}
