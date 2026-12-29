import { normalizeStoreUrl } from './store';

export type WooRestAuth = {
  storeUrl: string;
  consumerKey: string;
  consumerSecret: string;
};

function apiBase(storeUrl: string): string {
  return `${storeUrl.replace(/\/$/, '')}/wp-json/wc/v3`;
}

function basicAuthHeader(key: string, secret: string): string {
  return `Basic ${Buffer.from(`${key}:${secret}`).toString('base64')}`;
}

export async function verifyWooCredentials(
  auth: WooRestAuth,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const storeUrl = normalizeStoreUrl(auth.storeUrl);
  if (!storeUrl) return { ok: false, error: 'Invalid store URL' };

  const res = await fetch(`${apiBase(storeUrl)}/orders?per_page=1`, {
    headers: {
      Accept: 'application/json',
      Authorization: basicAuthHeader(auth.consumerKey, auth.consumerSecret),
    },
  });

  if (res.ok) return { ok: true };

  const text = await res.text().catch(() => '');
  if (res.status === 401 || res.status === 403) {
    return { ok: false, error: 'Invalid WooCommerce API keys' };
  }
  return {
    ok: false,
    error: `WooCommerce API error (${res.status}): ${text.slice(0, 200)}`,
  };
}

export async function fetchWooOrder(
  auth: WooRestAuth,
  orderId: string | number,
): Promise<Record<string, unknown> | null> {
  const storeUrl = normalizeStoreUrl(auth.storeUrl);
  if (!storeUrl) return null;

  const url = `${apiBase(storeUrl)}/orders/${orderId}`;
  const headers = {
    Accept: 'application/json',
    Authorization: basicAuthHeader(auth.consumerKey, auth.consumerSecret),
  };

  // Store hosts are often slow from EC2; retry once on timeout/network errors.
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers,
        cache: 'no-store',
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        console.warn(
          `[woocommerce] fetch order ${orderId} failed (${res.status}): ${text.slice(0, 200)}`,
        );
        return null;
      }
      return (await res.json()) as Record<string, unknown>;
    } catch (err) {
      console.warn(
        `[woocommerce] fetch order ${orderId} attempt ${attempt} failed:`,
        err,
      );
      if (attempt === 2) return null;
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }

  return null;
}

export async function* listWooOrders(
  auth: WooRestAuth,
  window: { after: string | null; through: string },
): AsyncGenerator<Record<string, unknown>> {
  const query = new URLSearchParams({
    per_page: '100',
    dates_are_gmt: 'true',
    orderby: 'id',
    order: 'asc',
    modified_before: window.through.slice(0, 19),
  });
  if (window.after) query.set('modified_after', window.after.slice(0, 19));

  for (let page = 1; ; page++) {
    query.set('page', String(page));
    const response = await fetch(`${apiBase(auth.storeUrl)}/orders?${query}`, {
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
      headers: {
        Accept: 'application/json',
        Authorization: basicAuthHeader(auth.consumerKey, auth.consumerSecret),
      },
    });
    if (!response.ok) throw new Error(`WooCommerce order list failed (${response.status})`);
    const orders = await response.json();
    if (!Array.isArray(orders)) throw new Error('Invalid WooCommerce order list');
    yield* orders;
    if (orders.length < 100 || page >= Number(response.headers.get('x-wp-totalpages') || Infinity)) {
      return;
    }
  }
}
