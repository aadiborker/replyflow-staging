/**
 * Append / overwrite standard UTM query params on a URL while keeping
 * any existing query string (e.g. Shopify recover `key=`).
 */

export type UtmParams = {
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  utm_content?: string;
};

/** Default WhatsApp attribution for Campco outbound links. */
export const CAMPCO_WHATSAPP_UTM = {
  utm_source: 'whatsapp',
  utm_medium: 'message',
} as const;

export function withUtmParams(rawUrl: string, utm: UtmParams): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return trimmed;
  try {
    const u = new URL(trimmed);
    u.searchParams.set('utm_source', utm.utm_source);
    u.searchParams.set('utm_medium', utm.utm_medium);
    u.searchParams.set('utm_campaign', utm.utm_campaign);
    if (utm.utm_content?.trim()) {
      u.searchParams.set('utm_content', utm.utm_content.trim());
    }
    return u.toString();
  } catch {
    return trimmed;
  }
}

/** Last path segment as utm_content (product / collection slug). */
export function utmContentFromUrl(rawUrl: string): string {
  try {
    const path = new URL(rawUrl).pathname.replace(/\/+$/, '');
    const seg = path.split('/').filter(Boolean).pop();
    return seg || 'link';
  } catch {
    return 'link';
  }
}

export function campcoShopUrl(rawUrl: string): string {
  return withUtmParams(rawUrl, {
    ...CAMPCO_WHATSAPP_UTM,
    utm_campaign: 'shop',
    utm_content: utmContentFromUrl(rawUrl),
  });
}

export function campcoAbandonedCheckoutUrl(rawUrl: string): string {
  return withUtmParams(rawUrl, {
    ...CAMPCO_WHATSAPP_UTM,
    utm_campaign: 'abandoned_cart',
    utm_content: 'recover',
  });
}

/** Shopify order status / authenticate URL after a failed payment. */
export function campcoPaymentRetryUrl(rawUrl: string): string {
  return withUtmParams(rawUrl, {
    ...CAMPCO_WHATSAPP_UTM,
    utm_campaign: 'payment_failed',
    utm_content: 'retry',
  });
}
