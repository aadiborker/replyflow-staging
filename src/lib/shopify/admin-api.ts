import { getShopifyApiVersion } from './config';
import { normalizeShopDomain } from './shop';

export async function fetchShopifyOrder(
  shop: string,
  accessToken: string,
  orderId: string | number,
): Promise<Record<string, unknown> | null> {
  const domain = normalizeShopDomain(shop);
  if (!domain) return null;

  const version = getShopifyApiVersion();
  const res = await fetch(
    `https://${domain}/admin/api/${version}/orders/${orderId}.json`,
    {
      headers: {
        Accept: 'application/json',
        'X-Shopify-Access-Token': accessToken,
      },
    },
  );

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    console.warn(
      `[shopify] fetch order ${orderId} failed (${res.status}): ${text.slice(0, 200)}`,
    );
    return null;
  }

  const data = (await res.json()) as { order?: Record<string, unknown> };
  return data.order ?? null;
}

/**
 * Find an order by storefront name / number (e.g. "1001" or "#1001").
 * Uses Shopify Admin `orders.json?name=`.
 */
/**
 * Recent orders with fulfillments embedded (for Shipments sync).
 */
export async function fetchRecentShopifyOrders(
  shop: string,
  accessToken: string,
  limit = 50,
): Promise<Record<string, unknown>[]> {
  const domain = normalizeShopDomain(shop);
  if (!domain) return [];

  const version = getShopifyApiVersion();
  const url = new URL(
    `https://${domain}/admin/api/${version}/orders.json`,
  );
  url.searchParams.set('status', 'any');
  url.searchParams.set('limit', String(Math.min(Math.max(limit, 1), 250)));
  url.searchParams.set(
    'fields',
    'id,name,phone,email,customer,shipping_address,billing_address,fulfillments',
  );

  const res = await fetch(url.toString(), {
    headers: {
      Accept: 'application/json',
      'X-Shopify-Access-Token': accessToken,
    },
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    console.warn(
      `[shopify] fetch recent orders failed (${res.status}): ${text.slice(0, 200)}`,
    );
    return [];
  }

  const data = (await res.json()) as { orders?: Record<string, unknown>[] };
  return data.orders ?? [];
}

export async function findShopifyOrderByName(
  shop: string,
  accessToken: string,
  orderRef: string,
): Promise<Record<string, unknown> | null> {
  const domain = normalizeShopDomain(shop);
  const name = orderRef.trim().replace(/^#/, '');
  if (!domain || !name) return null;

  const version = getShopifyApiVersion();
  const url = new URL(
    `https://${domain}/admin/api/${version}/orders.json`,
  );
  url.searchParams.set('status', 'any');
  url.searchParams.set('name', name);
  url.searchParams.set('limit', '1');

  const res = await fetch(url.toString(), {
    headers: {
      Accept: 'application/json',
      'X-Shopify-Access-Token': accessToken,
    },
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    console.warn(
      `[shopify] find order name=${name} failed (${res.status}): ${text.slice(0, 200)}`,
    );
    return null;
  }

  const data = (await res.json()) as { orders?: Record<string, unknown>[] };
  return data.orders?.[0] ?? null;
}
