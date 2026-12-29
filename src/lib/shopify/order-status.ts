/**
 * Resolve a customer's order number against the account's Shopify
 * connection and return a WhatsApp-ready status summary.
 * When Shopify has a tracker URL / consignment ID, wrap it through
 * /l/{code} so the customer gets the copy + open landing page.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

import { findShopifyOrderByName } from './admin-api';
import { extractOrderNumber, extractOrderPhone } from './order';
import { resolveFulfillmentTracking } from './lifecycle';
import { decrypt } from '@/lib/whatsapp/encryption';
import { createTrackedOutboundLink } from '@/lib/tracking/tracked-links';
import { normalizePhone } from '@/lib/whatsapp/phone-utils';

function prettyStatus(raw: string | null | undefined): string {
  if (!raw || raw === 'null') return 'not available';
  return raw.replace(/_/g, ' ');
}

function latestFulfillment(
  order: Record<string, unknown>,
): Record<string, unknown> | null {
  const fulfillments = order.fulfillments;
  if (!Array.isArray(fulfillments) || fulfillments.length === 0) return null;
  const latest = fulfillments[fulfillments.length - 1];
  if (!latest || typeof latest !== 'object') return null;
  return latest as Record<string, unknown>;
}

export type OrderStatusReply = {
  text: string;
  /** ReplyFlow /l/{code} (or raw https tracker) for a tappable track line. */
  trackUrl: string | null;
};

export async function buildShopifyOrderStatusReply(
  db: SupabaseClient,
  accountId: string,
  orderRef: string,
  verify?: { contactId: string | null },
): Promise<OrderStatusReply> {
  const ref = orderRef.trim();
  if (!ref) {
    return {
      text: "I didn't catch an order number. Please send it again (example: #1234).",
      trackUrl: null,
    };
  }

  const { data: connection } = await db
    .from('shopify_connections')
    .select('shop_domain, access_token')
    .eq('account_id', accountId)
    .maybeSingle();

  if (!connection?.shop_domain || !connection.access_token) {
    return {
      text: "Shopify isn't connected for this account yet, so I can't look up orders automatically. A teammate will help shortly.",
      trackUrl: null,
    };
  }

  let accessToken: string;
  try {
    accessToken = decrypt(connection.access_token as string);
  } catch {
    return {
      text: "We couldn't reach Shopify right now. Please try again in a moment.",
      trackUrl: null,
    };
  }

  const order = await findShopifyOrderByName(
    connection.shop_domain as string,
    accessToken,
    ref,
  );

  if (!order && !verify) {
    return {
      text: `I couldn't find order *${ref}* in Shopify.\n\nPlease check the number (example: #1234) and try again — or reply with a different order number.`,
      trackUrl: null,
    };
  }

  if (verify) {
    const { data: contact } = verify.contactId
      ? await db.from('contacts').select('phone').eq('account_id', accountId).eq('id', verify.contactId).maybeSingle()
      : { data: null };
    const orderPhone = normalizePhone(order ? extractOrderPhone(order) ?? '' : '');
    const contactPhone = normalizePhone(contact?.phone ?? '');
    const indiaNumber = (phone: string) => /^[6-9]\d{9}$/.test(phone) ? `91${phone}` : phone;
    if (!orderPhone || !contactPhone || indiaNumber(orderPhone) !== indiaNumber(contactPhone)) {
      return {
        text: "I couldn’t verify this order with your WhatsApp number. You can try another order or chat with our team.",
        trackUrl: null,
      };
    }
  }
  if (!order) throw new Error('Shopify order verification failed');

  const number = extractOrderNumber(order);
  const financial = prettyStatus(
    typeof order.financial_status === 'string'
      ? order.financial_status
      : null,
  );
  const fulfillment = prettyStatus(
    typeof order.fulfillment_status === 'string'
      ? order.fulfillment_status
      : 'unfulfilled',
  );

  const packed = latestFulfillment(order);
  const tracking = packed ? resolveFulfillmentTracking(packed) : null;
  const hasTrack =
    tracking &&
    ((tracking.destinationUrl && /^https?:\/\//i.test(tracking.destinationUrl)) ||
      (tracking.display && tracking.display !== 'your tracking link'));

  let text =
    `Here's the latest for order *${number}*:\n\n` +
    `• Payment: ${financial}\n` +
    `• Fulfillment: ${fulfillment}`;

  if (hasTrack && tracking) {
    if (tracking.carrier) {
      text += `\n• Courier: ${tracking.carrier}`;
    }
    if (
      tracking.display &&
      tracking.display !== 'your tracking link' &&
      !/^https?:\/\//i.test(tracking.display)
    ) {
      text += `\n• Tracking ID: ${tracking.display}`;
    }
  } else {
    text +=
      '\n\nNo tracking yet — we will share a link here once your order ships.';
    return { text, trackUrl: null };
  }

  let trackUrl: string | null = tracking.destinationUrl;
  if (trackUrl && /^https?:\/\//i.test(trackUrl)) {
    try {
      const displayCode =
        tracking.display &&
        tracking.display !== 'your tracking link' &&
        !/^https?:\/\//i.test(tracking.display)
          ? tracking.display
          : null;
      const { trackedUrl } = await createTrackedOutboundLink(db, {
        accountId,
        destinationUrl: trackUrl,
        label: `Track ${number}`,
        sourceKind: 'order_shipped',
        displayCode,
      });
      trackUrl = trackedUrl;
    } catch (err) {
      console.warn(
        '[order-status] tracked link failed, using carrier URL:',
        err instanceof Error ? err.message : err,
      );
    }
  } else {
    trackUrl = null;
  }

  if (trackUrl) {
    text +=
      '\n\nTap *Track it here* to copy your tracking number, then open the courier page.';
  }

  return { text, trackUrl };
}

/** Inbox/legacy helper — text only (track URL is appended when present). */
export async function buildShopifyOrderStatusMessage(
  db: SupabaseClient,
  accountId: string,
  orderRef: string,
): Promise<string> {
  const { text, trackUrl } = await buildShopifyOrderStatusReply(
    db,
    accountId,
    orderRef,
  );
  if (!trackUrl) return text;
  return `${text}\n\nTrack it here:\n${trackUrl}`;
}
