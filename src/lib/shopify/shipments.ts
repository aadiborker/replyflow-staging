/**
 * Persist Shopify fulfillment tracking for the Orders / Shipments menu.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

import { fetchRecentShopifyOrders } from './admin-api';
import {
  hasUsableTracking,
  resolveFulfillmentTracking,
} from './lifecycle';
import {
  extractOrderCustomerName,
  extractOrderNumber,
  extractOrderPhone,
} from './order';

export type ShopifyShipmentInput = {
  accountId: string;
  shopDomain: string;
  shopifyOrderId: string;
  shopifyFulfillmentId?: string | null;
  orderNumber?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  trackingNumber?: string | null;
  trackingUrl?: string | null;
  carrier?: string | null;
  conversationId?: string | null;
  contactId?: string | null;
  whatsappSentAt?: string | null;
  source?: 'webhook' | 'sync';
};

export function shipmentDedupeKey(
  fulfillmentId: string | null | undefined,
  trackingNumber: string | null | undefined,
  orderId: string,
): string {
  const track = (trackingNumber ?? '').trim().toLowerCase().replace(/\s+/g, '');
  const fid = (fulfillmentId ?? '').trim();
  if (fid && track) return `${fid}:${track}`;
  if (fid) return `${fid}:_`;
  if (track) return `${orderId}:${track}`;
  return `${orderId}:_`;
}

/** Prefer a bare consignment ID over a tracker URL for the menu. */
export function preferredTrackingNumber(
  display: string,
  bareNumber?: string | null,
): string | null {
  const bare = bareNumber?.trim();
  if (bare && !/^https?:\/\//i.test(bare)) return bare;
  const d = display.trim();
  if (!d || d === 'your tracking link') return null;
  if (/^https?:\/\//i.test(d)) return null;
  return d;
}

export async function upsertShopifyShipment(
  db: SupabaseClient,
  input: ShopifyShipmentInput,
): Promise<void> {
  const orderId = input.shopifyOrderId.trim();
  if (!orderId) return;

  const trackingNumber = input.trackingNumber?.trim() || null;
  const trackingUrl = input.trackingUrl?.trim() || null;
  if (!trackingNumber && !trackingUrl) return;

  const dedupe_key = shipmentDedupeKey(
    input.shopifyFulfillmentId,
    trackingNumber,
    orderId,
  );

  const { data: existing } = await db
    .from('shopify_shipments')
    .select(
      'id, whatsapp_sent_at, conversation_id, contact_id, customer_name, customer_phone, order_number, tracking_url, carrier',
    )
    .eq('account_id', input.accountId)
    .eq('shop_domain', input.shopDomain)
    .eq('dedupe_key', dedupe_key)
    .maybeSingle();

  const patch = {
    shopify_order_id: orderId,
    shopify_fulfillment_id: input.shopifyFulfillmentId?.trim() || null,
    order_number: input.orderNumber?.trim() || existing?.order_number || null,
    customer_name:
      input.customerName?.trim() || existing?.customer_name || null,
    customer_phone:
      input.customerPhone?.trim() || existing?.customer_phone || null,
    tracking_number: trackingNumber,
    tracking_url: trackingUrl || existing?.tracking_url || null,
    carrier: input.carrier?.trim() || existing?.carrier || null,
    conversation_id:
      input.conversationId ?? existing?.conversation_id ?? null,
    contact_id: input.contactId ?? existing?.contact_id ?? null,
    whatsapp_sent_at:
      input.whatsappSentAt ?? existing?.whatsapp_sent_at ?? null,
    source: input.source ?? 'webhook',
    updated_at: new Date().toISOString(),
  };

  if (existing?.id) {
    const { error } = await db
      .from('shopify_shipments')
      .update(patch)
      .eq('id', existing.id);
    if (error) console.error('[shopify] update shipment:', error);
    return;
  }

  const { error } = await db.from('shopify_shipments').insert({
    account_id: input.accountId,
    shop_domain: input.shopDomain,
    dedupe_key,
    ...patch,
  });
  if (error) {
    // Race: another writer inserted first — retry as update.
    if (error.code === '23505') {
      await db
        .from('shopify_shipments')
        .update(patch)
        .eq('account_id', input.accountId)
        .eq('shop_domain', input.shopDomain)
        .eq('dedupe_key', dedupe_key);
      return;
    }
    console.error('[shopify] insert shipment:', error);
  }
}

export async function syncShipmentsFromShopify(
  db: SupabaseClient,
  params: {
    accountId: string;
    shopDomain: string;
    accessToken: string;
    limit?: number;
  },
): Promise<{ upserted: number }> {
  const orders = await fetchRecentShopifyOrders(
    params.shopDomain,
    params.accessToken,
    params.limit ?? 50,
  );

  let upserted = 0;
  for (const order of orders) {
    const orderId = order.id != null ? String(order.id) : null;
    if (!orderId) continue;

    const fulfillments = Array.isArray(order.fulfillments)
      ? (order.fulfillments as Record<string, unknown>[])
      : [];

    for (const fulfillment of fulfillments) {
      const tracking = resolveFulfillmentTracking(fulfillment);
      if (!hasUsableTracking(tracking.display)) continue;

      const bareNumber =
        typeof fulfillment.tracking_number === 'string'
          ? fulfillment.tracking_number.trim()
          : '';
      const carrier =
        typeof fulfillment.tracking_company === 'string'
          ? fulfillment.tracking_company.trim()
          : null;

      await upsertShopifyShipment(db, {
        accountId: params.accountId,
        shopDomain: params.shopDomain,
        shopifyOrderId: orderId,
        shopifyFulfillmentId:
          fulfillment.id != null ? String(fulfillment.id) : null,
        orderNumber: extractOrderNumber(order),
        customerName: extractOrderCustomerName(order),
        customerPhone: extractOrderPhone(order),
        trackingNumber: preferredTrackingNumber(
          tracking.display,
          bareNumber || null,
        ),
        trackingUrl: tracking.destinationUrl,
        carrier,
        source: 'sync',
      });
      upserted += 1;
    }
  }

  return { upserted };
}
