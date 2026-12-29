import { extractShopifyOrderAttribution } from '@/lib/tracking/order-attribution';
// POST /api/shopify/webhook — Shopify order lifecycle → WhatsApp templates.

import { NextResponse } from 'next/server';

import { supabaseAdmin } from '@/lib/flows/admin-client';
import {
  productSummary,
  upsertAbandonedCheckoutReminder,
} from '@/lib/shopify/abandoned';
import {
  getShopifyCatalogueShop,
  isShopifyConfigured,
} from '@/lib/shopify/config';
import { requestShopifyCatalogueRefresh } from '@/lib/shopify/catalogue-sync';
import { isShopifyCatalogueTopic } from '@/lib/shopify/webhooks';
import { verifyShopifyWebhookHmac } from '@/lib/shopify/hmac';
import {
  buildOrderShippedBodyParams,
  claimShopifyEvent,
  firstNameFrom,
  getTemplateBodyVariableCount,
  hasUsableTracking,
  resolveFulfillmentTracking,
  resolveOrderContact,
  sendLifecycleTemplate,
  SendMessageError,
  trackingNotifyEventKey,
} from '@/lib/shopify/lifecycle';
import {
  preferredTrackingNumber,
  upsertShopifyShipment,
} from '@/lib/shopify/shipments';
import {
  extractOrderCustomerName,
  extractOrderNumber,
  extractOrderPhone,
} from '@/lib/shopify/order';
import { normalizeShopDomain } from '@/lib/shopify/shop';
import { recordShopifyOrderAttribution } from '@/lib/tracking/order-attribution';
import { campcoPaymentRetryUrl } from '@/lib/tracking/utm';
import { decrypt } from '@/lib/whatsapp/encryption';
import { resolveConversationByPhone } from '@/lib/whatsapp/resolve-conversation';
import { sendMessageToConversation } from '@/lib/whatsapp/send-message';
import { recordDeliveryFollowup } from '@/lib/commerce/delivery-thank-you';

type ShopifyConnectionRow = {
  account_id: string;
  access_token: string;
  order_template_name: string | null;
  order_template_language: string | null;
  abandoned_delay_hours: number | null;
  shipped_template_name: string | null;
  out_for_delivery_template_name: string | null;
  delivered_template_name: string | null;
  cancelled_template_name: string | null;
  payment_failed_template_name: string | null;
  thank_you_enabled: boolean;
  thank_you_template_name: string | null;
  thank_you_delay_hours: number;
};

export async function POST(request: Request) {
  try {
    if (!isShopifyConfigured()) {
      return NextResponse.json({ error: 'not configured' }, { status: 503 });
    }

    const rawBody = await request.text();
    const hmac = request.headers.get('x-shopify-hmac-sha256');
    if (!verifyShopifyWebhookHmac(rawBody, hmac)) {
      return NextResponse.json({ error: 'Invalid HMAC' }, { status: 401 });
    }

    const topic = request.headers.get('x-shopify-topic') ?? '';
    const shopHeader = request.headers.get('x-shopify-shop-domain') ?? '';
    const shop = normalizeShopDomain(shopHeader);
    if (!shop) {
      return NextResponse.json({ error: 'Invalid shop' }, { status: 400 });
    }

    const db = supabaseAdmin();
    if (isShopifyCatalogueTopic(topic)) {
      if (shop !== getShopifyCatalogueShop()) {
        return NextResponse.json({ ok: true, ignored: topic });
      }
      await requestShopifyCatalogueRefresh(db, shop);
      return NextResponse.json({ ok: true, queued: true });
    }
    const { data: connectionRaw, error: connErr } = await db
      .from('shopify_connections')
      .select(
        'account_id, access_token, order_template_name, order_template_language, abandoned_delay_hours, shipped_template_name, out_for_delivery_template_name, delivered_template_name, cancelled_template_name, payment_failed_template_name, thank_you_enabled, thank_you_template_name, thank_you_delay_hours'
      )
      .eq('shop_domain', shop)
      .maybeSingle();

    if (connErr || !connectionRaw) {
      console.warn(`[shopify/webhook] no connection for shop ${shop}`);
      return NextResponse.json({ ok: true, skipped: 'no_connection' });
    }

    const connection = connectionRaw as unknown as ShopifyConnectionRow;
    const accountId = connection.account_id;
    const templateLanguage = connection.order_template_language || 'en';
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
    }

    if (topic === 'checkouts/create' || topic === 'checkouts/update') {
      const delayHours =
        typeof connection.abandoned_delay_hours === 'number'
          ? connection.abandoned_delay_hours
          : 10;
      const result = await upsertAbandonedCheckoutReminder(db, {
        accountId,
        shopDomain: shop,
        checkout: payload,
        delayHours,
      });
      if (result.skipped === 'db') throw new Error('Checkout write failed');
      return NextResponse.json({ ok: true, topic, ...result });
    }

    if (
      [
        'orders/create',
        'orders/paid',
        'orders/updated',
        'orders/cancelled',
      ].includes(topic) &&
      payload.id != null
    ) {
      const utm = extractShopifyOrderAttribution(payload)?.utm;
      const { error } = await db.rpc('apply_shopify_recovery_order', {
        p_account: accountId,
        p_shop: shop,
        p_order: {
          id: String(payload.id),
          checkout_id: payload.checkout_id,
          token: payload.checkout_token,
          phone: extractOrderPhone(payload),
          email: payload.email,
          created: payload.created_at,
          updated: payload.updated_at,
          cancelled:
            topic === 'orders/cancelled' || Boolean(payload.cancelled_at),
          financial:
            payload.financial_status ??
            (topic === 'orders/paid' ? 'paid' : null),
          total: payload.current_total_price ?? payload.total_price,
          currency: payload.currency,
          products: productSummary(payload),
          tagged:
            utm?.utm_source === 'whatsapp' &&
            utm.utm_campaign === 'abandoned_cart',
        },
      });
      if (error) throw error;
      if (topic === 'orders/paid' || topic === 'orders/updated') {
        return NextResponse.json({ ok: true });
      }
    }

    if (topic === 'orders/create') {
      // Persist UTM + total for conversion reports even when WA template
      // is blank or the customer has no phone (idempotent upsert).
      try {
        await recordShopifyOrderAttribution(db, {
          accountId,
          shopDomain: shop,
          payload,
        });
      } catch (attrErr) {
        console.error('[shopify/webhook] attribution failed:', attrErr);
      }
      return handleOrderCreate({
        db,
        connection,
        accountId,
        shop,
        payload,
        templateLanguage,
      });
    }

    let accessToken = '';
    try {
      accessToken = decrypt(connection.access_token);
    } catch (err) {
      console.error('[shopify/webhook] decrypt token failed:', err);
      return NextResponse.json({ ok: true, skipped: 'bad_token' });
    }

    if (topic === 'orders/cancelled') {
      return handleOrderCancelled({
        db,
        connection,
        accountId,
        shop,
        payload,
        templateLanguage,
        accessToken,
      });
    }

    if (topic === 'fulfillments/create') {
      return handleFulfillmentCreated({
        db,
        connection,
        accountId,
        shop,
        payload,
        templateLanguage,
        accessToken,
      });
    }

    if (topic === 'fulfillments/update') {
      return handleFulfillmentUpdated({
        db,
        connection,
        accountId,
        shop,
        payload,
        templateLanguage,
        accessToken,
      });
    }

    if (topic === 'fulfillment_events/create') {
      return handleFulfillmentEvent({
        db,
        connection,
        accountId,
        shop,
        payload,
        templateLanguage,
        accessToken,
      });
    }

    if (topic === 'order_transactions/create') {
      return handlePaymentFailed({
        db,
        connection,
        accountId,
        shop,
        payload,
        templateLanguage,
        accessToken,
      });
    }

    return NextResponse.json({ ok: true, ignored: topic });
  } catch (err) {
    if (err instanceof SendMessageError) {
      console.error(
        `[shopify/webhook] send failed: ${err.code} ${err.message}`
      );
      return NextResponse.json({
        ok: false,
        error: err.code,
        message: err.message,
      });
    }
    console.error('[shopify/webhook]', err);
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}

type HandlerCtx = {
  db: ReturnType<typeof supabaseAdmin>;
  connection: ShopifyConnectionRow;
  accountId: string;
  shop: string;
  payload: Record<string, unknown>;
  templateLanguage: string;
  accessToken?: string;
};

async function handleOrderCreate(ctx: HandlerCtx) {
  const { db, connection, accountId, shop, payload, templateLanguage } = ctx;
  const templateName = connection.order_template_name;
  if (!templateName) {
    return NextResponse.json({ ok: true, skipped: 'no_template' });
  }

  const shopifyOrderId =
    payload.id != null ? String(payload.id) : extractOrderNumber(payload);

  const claimed = await claimShopifyEvent(db, {
    accountId,
    shopDomain: shop,
    topic: 'orders/create',
    eventKey: shopifyOrderId,
  });
  if (!claimed) {
    return NextResponse.json({ ok: true, skipped: 'duplicate' });
  }

  const phone = extractOrderPhone(payload);
  const email = typeof payload.email === 'string' ? payload.email.trim() : null;

  if (!phone) {
    return NextResponse.json({ ok: true, skipped: 'no_phone' });
  }

  const name = extractOrderCustomerName(payload);
  const orderNumber = extractOrderNumber(payload);
  const firstName = firstNameFrom(name, email);

  const resolved = await resolveConversationByPhone(db, accountId, phone, name);
  await sendMessageToConversation(db, accountId, {
    conversationId: resolved.conversationId,
    messageType: 'template',
    templateName,
    templateLanguage,
    // Template body: Hi {{1}} … order #{{2}} — name then order number.
    templateParams: [firstName, orderNumber],
  });

  return NextResponse.json({
    ok: true,
    conversation_id: resolved.conversationId,
  });
}

async function handleOrderCancelled(ctx: HandlerCtx) {
  const {
    db,
    connection,
    accountId,
    shop,
    payload,
    templateLanguage,
    accessToken = '',
  } = ctx;
  const templateName = connection.cancelled_template_name;
  if (!templateName) {
    return NextResponse.json({ ok: true, skipped: 'no_template' });
  }

  const orderId = payload.id != null ? String(payload.id) : null;
  if (!orderId) {
    return NextResponse.json({ ok: true, skipped: 'no_order_id' });
  }

  const claimed = await claimShopifyEvent(db, {
    accountId,
    shopDomain: shop,
    topic: 'orders/cancelled',
    eventKey: orderId,
  });
  if (!claimed) {
    return NextResponse.json({ ok: true, skipped: 'duplicate' });
  }

  const contact = await resolveOrderContact(
    shop,
    accessToken,
    orderId,
    payload
  );
  if (!contact.phone) {
    return NextResponse.json({ ok: true, skipped: 'no_phone' });
  }

  const result = await sendLifecycleTemplate(db, {
    accountId,
    templateName,
    templateLanguage,
    phone: contact.phone,
    name: contact.name,
    templateParams: [firstNameFrom(contact.name), contact.orderNumber],
  });

  return NextResponse.json({ ok: true, ...result });
}

async function sendShippedWhatsApp(
  ctx: HandlerCtx,
  params: {
    orderId: string | null;
    fulfillmentId: string | null;
    display: string;
    destinationUrl: string | null;
    carrier?: string | null;
    bareTrackingNumber?: string | null;
  }
) {
  const {
    db,
    connection,
    accountId,
    shop,
    templateLanguage,
    accessToken = '',
  } = ctx;

  const contact = await resolveOrderContact(
    shop,
    accessToken,
    params.orderId,
    null
  );

  const trackingNumber = preferredTrackingNumber(
    params.display,
    params.bareTrackingNumber
  );
  const trackingUrl = params.destinationUrl;

  if (params.orderId && (trackingNumber || trackingUrl)) {
    await upsertShopifyShipment(db, {
      accountId,
      shopDomain: shop,
      shopifyOrderId: params.orderId,
      shopifyFulfillmentId: params.fulfillmentId,
      orderNumber: contact.orderNumber,
      customerName: contact.name,
      customerPhone: contact.phone,
      trackingNumber,
      trackingUrl,
      carrier: params.carrier,
      source: 'webhook',
    });
  }

  const templateName = connection.shipped_template_name;
  if (!templateName) {
    return NextResponse.json({ ok: true, skipped: 'no_template' });
  }

  if (!contact.phone) {
    return NextResponse.json({ ok: true, skipped: 'no_phone' });
  }

  const buttonUrl =
    params.destinationUrl && /^https?:\/\//i.test(params.destinationUrl)
      ? params.destinationUrl
      : null;

  const bodyVariableCount = await getTemplateBodyVariableCount(
    db,
    accountId,
    templateName,
    templateLanguage
  );
  const trackingForBody =
    trackingNumber ||
    (params.display !== 'your tracking link' ? params.display : '') ||
    'your tracking number';

  const result = await sendLifecycleTemplate(db, {
    accountId,
    templateName,
    templateLanguage,
    phone: contact.phone,
    name: contact.name,
    templateParams: buildOrderShippedBodyParams({
      firstName: firstNameFrom(contact.name),
      orderNumber: contact.orderNumber,
      carrier: params.carrier,
      trackingNumber: trackingForBody,
      bodyVariableCount,
    }),
    buttonDestinationUrl: buttonUrl,
    copyCode: trackingNumber,
  });

  if (params.orderId && (trackingNumber || trackingUrl)) {
    let contactId: string | null = null;
    const { data: conv } = await db
      .from('conversations')
      .select('contact_id')
      .eq('id', result.conversationId)
      .maybeSingle();
    if (conv?.contact_id) contactId = conv.contact_id as string;

    await upsertShopifyShipment(db, {
      accountId,
      shopDomain: shop,
      shopifyOrderId: params.orderId,
      shopifyFulfillmentId: params.fulfillmentId,
      orderNumber: contact.orderNumber,
      customerName: contact.name,
      customerPhone: contact.phone,
      trackingNumber,
      trackingUrl,
      carrier: params.carrier,
      conversationId: result.conversationId,
      contactId,
      whatsappSentAt: new Date().toISOString(),
      source: 'webhook',
    });
  }

  return NextResponse.json({ ok: true, ...result });
}

async function handleFulfillmentCreated(ctx: HandlerCtx) {
  const { db, accountId, shop, payload } = ctx;

  const fulfillmentId = payload.id != null ? String(payload.id) : null;
  const orderId = payload.order_id != null ? String(payload.order_id) : null;
  if (!fulfillmentId) {
    return NextResponse.json({ ok: true, skipped: 'no_fulfillment_id' });
  }

  const claimed = await claimShopifyEvent(db, {
    accountId,
    shopDomain: shop,
    topic: 'fulfillments/create',
    eventKey: fulfillmentId,
  });
  if (!claimed) {
    return NextResponse.json({ ok: true, skipped: 'duplicate' });
  }

  const tracking = resolveFulfillmentTracking(payload);
  const keySource = tracking.display;
  const trackingKey = trackingNotifyEventKey(fulfillmentId, keySource);
  if (trackingKey) {
    const trackingClaimed = await claimShopifyEvent(db, {
      accountId,
      shopDomain: shop,
      topic: 'fulfillment_tracking',
      eventKey: trackingKey,
    });
    if (!trackingClaimed) {
      // fulfillments/update already notified for this tracking.
      return NextResponse.json({
        ok: true,
        skipped: 'tracking_already_notified',
      });
    }
  }

  const bareNumber =
    typeof payload.tracking_number === 'string'
      ? payload.tracking_number.trim()
      : '';
  const carrier =
    typeof payload.tracking_company === 'string'
      ? payload.tracking_company.trim()
      : null;

  return sendShippedWhatsApp(ctx, {
    orderId,
    fulfillmentId,
    display: tracking.display,
    destinationUrl: tracking.destinationUrl,
    carrier,
    bareTrackingNumber: bareNumber || null,
  });
}

/**
 * Tracking added/changed after the first fulfill → WhatsApp again
 * (same order_shipped template), once per distinct tracking value.
 */
async function handleFulfillmentUpdated(ctx: HandlerCtx) {
  const { db, accountId, shop, payload } = ctx;

  const fulfillmentId = payload.id != null ? String(payload.id) : null;
  const orderId = payload.order_id != null ? String(payload.order_id) : null;
  if (!fulfillmentId) {
    return NextResponse.json({ ok: true, skipped: 'no_fulfillment_id' });
  }

  const tracking = resolveFulfillmentTracking(payload);
  if (!hasUsableTracking(tracking.display)) {
    return NextResponse.json({ ok: true, skipped: 'no_tracking' });
  }

  const trackingKey = trackingNotifyEventKey(fulfillmentId, tracking.display);
  if (!trackingKey) {
    return NextResponse.json({ ok: true, skipped: 'no_tracking' });
  }

  const claimed = await claimShopifyEvent(db, {
    accountId,
    shopDomain: shop,
    topic: 'fulfillment_tracking',
    eventKey: trackingKey,
  });
  if (!claimed) {
    return NextResponse.json({ ok: true, skipped: 'duplicate' });
  }

  const bareNumber =
    typeof payload.tracking_number === 'string'
      ? payload.tracking_number.trim()
      : '';
  const carrier =
    typeof payload.tracking_company === 'string'
      ? payload.tracking_company.trim()
      : null;

  return sendShippedWhatsApp(ctx, {
    orderId,
    fulfillmentId,
    display: tracking.display,
    destinationUrl: tracking.destinationUrl,
    carrier,
    bareTrackingNumber: bareNumber || null,
  });
}

async function handleFulfillmentEvent(ctx: HandlerCtx) {
  const {
    db,
    connection,
    accountId,
    shop,
    payload,
    templateLanguage,
    accessToken = '',
  } = ctx;

  const status =
    typeof payload.status === 'string' ? payload.status.toLowerCase() : '';
  let templateName: string | null = null;
  let topicKey = '';

  if (status === 'out_for_delivery') {
    templateName = connection.out_for_delivery_template_name;
    topicKey = 'fulfillment_events/out_for_delivery';
  } else if (status === 'delivered') {
    templateName = connection.delivered_template_name;
    topicKey = 'fulfillment_events/delivered';
  } else {
    return NextResponse.json({ ok: true, skipped: 'status', status });
  }

  if (!templateName) {
    return NextResponse.json({ ok: true, skipped: 'no_template' });
  }

  const eventId = payload.id != null ? String(payload.id) : null;
  if (!eventId) {
    return NextResponse.json({ ok: true, skipped: 'no_event_id' });
  }

  const claimed = await claimShopifyEvent(db, {
    accountId,
    shopDomain: shop,
    topic: topicKey,
    eventKey: eventId,
  });
  if (!claimed) {
    return NextResponse.json({ ok: true, skipped: 'duplicate' });
  }

  const orderId = payload.order_id != null ? String(payload.order_id) : null;
  const contact = await resolveOrderContact(shop, accessToken, orderId, null);
  if (!contact.phone) {
    return NextResponse.json({ ok: true, skipped: 'no_phone' });
  }

  const result = await sendLifecycleTemplate(db, {
    accountId,
    templateName,
    templateLanguage,
    phone: contact.phone,
    name: contact.name,
    templateParams: [firstNameFrom(contact.name), contact.orderNumber],
  });

  if (status === 'delivered' && orderId && connection.thank_you_enabled && connection.thank_you_template_name) {
    await recordDeliveryFollowup(db, {
      accountId,
      platform: 'shopify',
      orderId,
      deliveryMessageId: result.whatsappMessageId,
      phone: contact.phone,
      customerName: contact.name,
      templateName: connection.thank_you_template_name,
      templateLanguage,
      delayHours: connection.thank_you_delay_hours,
    });
  }

  return NextResponse.json({ ok: true, status, ...result });
}

async function handlePaymentFailed(ctx: HandlerCtx) {
  const {
    db,
    connection,
    accountId,
    shop,
    payload,
    templateLanguage,
    accessToken = '',
  } = ctx;

  const status =
    typeof payload.status === 'string' ? payload.status.toLowerCase() : '';
  if (status !== 'failure' && status !== 'error') {
    return NextResponse.json({ ok: true, skipped: 'not_failed', status });
  }

  const templateName = connection.payment_failed_template_name;
  if (!templateName) {
    return NextResponse.json({ ok: true, skipped: 'no_template' });
  }

  const txnId = payload.id != null ? String(payload.id) : null;
  if (!txnId) {
    return NextResponse.json({ ok: true, skipped: 'no_txn_id' });
  }

  const claimed = await claimShopifyEvent(db, {
    accountId,
    shopDomain: shop,
    topic: 'order_transactions/failure',
    eventKey: txnId,
  });
  if (!claimed) {
    return NextResponse.json({ ok: true, skipped: 'duplicate' });
  }

  const orderId = payload.order_id != null ? String(payload.order_id) : null;
  const contact = await resolveOrderContact(shop, accessToken, orderId, null);
  if (!contact.phone) {
    return NextResponse.json({ ok: true, skipped: 'no_phone' });
  }

  const rawRetry =
    typeof contact.order?.order_status_url === 'string'
      ? contact.order.order_status_url.trim()
      : '';
  const retryUrl = rawRetry ? campcoPaymentRetryUrl(rawRetry) : null;

  // Body keeps a short {{3}} so templates without a Retry button still
  // make sense; the real destination goes on the URL button (+ UTMs).
  const result = await sendLifecycleTemplate(db, {
    accountId,
    templateName,
    templateLanguage,
    phone: contact.phone,
    name: contact.name,
    templateParams: [
      firstNameFrom(contact.name),
      contact.orderNumber,
      retryUrl ? 'the Retry button below' : 'your store checkout',
    ],
    buttonDestinationUrl: retryUrl,
    buttonLabel: 'Payment retry',
    buttonSourceKind: 'payment_failed',
  });

  return NextResponse.json({ ok: true, ...result });
}
