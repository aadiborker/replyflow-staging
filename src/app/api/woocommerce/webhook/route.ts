// POST /api/woocommerce/webhook — WooCommerce order lifecycle → WhatsApp.

import { NextResponse } from 'next/server';

import { supabaseAdmin } from '@/lib/flows/admin-client';
import { getWooAppUrl } from '@/lib/woocommerce/config';
import { verifyWooWebhookSignature } from '@/lib/woocommerce/hmac';
import {
  claimWooEvent,
  firstNameFrom,
  sendLifecycleTemplate,
  SendMessageError,
  type WooConnectionRow,
} from '@/lib/woocommerce/lifecycle';
import {
  extractOrderCustomerName,
  extractOrderEmail,
  extractOrderGrandTotal,
  extractOrderItemsSummary,
  extractOrderNumber,
  extractOrderNumberPlain,
  extractOrderPhone,
  extractOrderStatus,
} from '@/lib/woocommerce/order';
import { cancelWooAbandonedCart } from '@/lib/woocommerce/abandoned';
import { fetchWooOrder } from '@/lib/woocommerce/rest-api';
import { observeOrderStatus } from '@/lib/woocommerce/status';
import { normalizeStoreUrl } from '@/lib/woocommerce/store';
import { decrypt } from '@/lib/whatsapp/encryption';
import { recordDeliveryFollowup } from '@/lib/commerce/delivery-thank-you';

type ConnectionSecrets = WooConnectionRow & {
  webhook_secret: string;
  consumer_key: string | null;
  consumer_secret: string | null;
  thank_you_enabled: boolean;
  thank_you_template_name: string | null;
  thank_you_delay_hours: number;
};

const STATUS_CONFIG = {
  processing: {
    topic: 'order.processing',
    templateField: 'order_template_name',
  },
  shipped: {
    topic: 'order.shipped',
    templateField: 'shipped_template_name',
  },
  cancelled: {
    topic: 'order.cancelled',
    templateField: 'cancelled_template_name',
  },
  completed: {
    topic: 'order.delivered',
    templateField: 'delivered_template_name',
  },
} as const;

type MappedStatus = keyof typeof STATUS_CONFIG;

function isMappedStatus(status: string): status is MappedStatus {
  return Object.hasOwn(STATUS_CONFIG, status);
}

export async function POST(request: Request) {
  try {
    if (!getWooAppUrl()) {
      return NextResponse.json({ error: 'not configured' }, { status: 503 });
    }

    const rawBody = await request.text();
    const topic = request.headers.get('x-wc-webhook-topic') ?? '';
    const source = request.headers.get('x-wc-webhook-source') ?? '';
    const signature = request.headers.get('x-wc-webhook-signature');

    // Woo sends an empty ping when the webhook is first created.
    if (!topic || topic.startsWith('action.woocommerce_')) {
      return NextResponse.json({ ok: true, ping: true });
    }

    const storeUrl = normalizeStoreUrl(source);
    if (!storeUrl) {
      return NextResponse.json({ error: 'Invalid source' }, { status: 400 });
    }

    const db = supabaseAdmin();
    const selectCols =
      'account_id, store_url, webhook_secret, consumer_key, consumer_secret, order_template_name, order_template_language, shipped_template_name, delivered_template_name, cancelled_template_name, thank_you_enabled, thank_you_template_name, thank_you_delay_hours';

    let { data: match, error: connErr } = await db
      .from('woocommerce_connections')
      .select(selectCols)
      .eq('store_url', storeUrl)
      .maybeSingle();

    // WordPress may report http while we stored https (or vice versa).
    if (!match && !connErr) {
      const alt = storeUrl.startsWith('https://')
        ? `http://${storeUrl.slice('https://'.length)}`
        : storeUrl.startsWith('http://')
          ? `https://${storeUrl.slice('http://'.length)}`
          : null;
      if (alt) {
        const altRes = await db
          .from('woocommerce_connections')
          .select(selectCols)
          .eq('store_url', alt)
          .maybeSingle();
        match = altRes.data;
        connErr = altRes.error;
      }
    }

    if (connErr) {
      console.error('[woocommerce/webhook] load connections:', connErr);
      return NextResponse.json({ error: 'db' }, { status: 500 });
    }

    if (!match) {
      console.warn(`[woocommerce/webhook] no connection for ${storeUrl}`);
      return NextResponse.json({ ok: true, skipped: 'no_connection' });
    }

    let webhookSecret = '';
    try {
      webhookSecret = decrypt(match.webhook_secret as string);
    } catch (err) {
      console.error('[woocommerce/webhook] decrypt webhook secret failed:', err);
      return NextResponse.json({ ok: true, skipped: 'bad_secret' });
    }

    if (!verifyWooWebhookSignature(rawBody, signature, webhookSecret)) {
      return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
    }

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
    }

    const connection = match as unknown as ConnectionSecrets;
    const accountId = connection.account_id;
    const templateLanguage = connection.order_template_language || 'en';
    const canonicalStore = normalizeStoreUrl(connection.store_url) ?? storeUrl;

    const ctx: HandlerCtx = {
      db,
      connection,
      accountId,
      storeUrl: canonicalStore,
      payload,
      templateLanguage,
    };

    if (topic === 'order.updated') {
      return handleOrderStatusEvent(ctx);
    }

    return NextResponse.json({ ok: true, ignored: topic });
  } catch (err) {
    if (err instanceof SendMessageError) {
      console.error(
        `[woocommerce/webhook] send failed: ${err.code} ${err.message}`,
      );
      // Non-2xx so WooCommerce retries; we release the claim below on failure.
      return NextResponse.json(
        { ok: false, error: err.code, message: err.message },
        { status: 500 },
      );
    }
    console.error('[woocommerce/webhook]', err);
    return NextResponse.json({ error: 'Internal error' }, { status: 500 });
  }
}

type HandlerCtx = {
  db: ReturnType<typeof supabaseAdmin>;
  connection: ConnectionSecrets;
  accountId: string;
  storeUrl: string;
  payload: Record<string, unknown>;
  templateLanguage: string;
};

async function handleOrderStatusEvent(ctx: HandlerCtx) {
  const webhookStatus = extractOrderStatus(ctx.payload);
  const orderId = ctx.payload.id != null ? String(ctx.payload.id) : '?';

  // Mapped statuses send WhatsApp directly from the webhook payload.
  // REST timeouts (ETIMEDOUT) were failing Processing even when the payload
  // was already correct.
  let resolvedStatus = webhookStatus;
  if (!isMappedStatus(webhookStatus)) {
    const refreshed = await refreshPendingOrderPayload(ctx);
    ctx.payload = refreshed.payload;
    resolvedStatus = extractOrderStatus(ctx.payload);

    if (!isMappedStatus(resolvedStatus)) {
      if (refreshed.fetchFailed) {
        console.warn(
          `[woocommerce/webhook] live fetch failed while status=${resolvedStatus} webhook=${webhookStatus} order=${orderId}; asking Woo to retry`,
        );
        return NextResponse.json(
          { ok: false, skipped: 'live_fetch_failed', status: resolvedStatus },
          { status: 503 },
        );
      }
      console.info(
        `[woocommerce/webhook] skip unmapped status=${resolvedStatus || '(empty)'} webhook=${webhookStatus} order=${orderId}`,
      );
      return NextResponse.json({
        ok: true,
        skipped: 'unmapped_status',
        status: resolvedStatus,
      });
    }
  }

  if (!isMappedStatus(resolvedStatus)) {
    return NextResponse.json({
      ok: true,
      skipped: 'unmapped_status',
      status: resolvedStatus,
    });
  }
  const status: MappedStatus = resolvedStatus;

  const transitionId = await observeOrderStatus(ctx, true);
  if (!transitionId) {
    console.info(
      `[woocommerce/webhook] skip no_status_change status=${status} order=${orderId}`,
    );
    return NextResponse.json({ ok: true, skipped: 'no_status_change', status });
  }

  const config = STATUS_CONFIG[status];
  console.info(
    `[woocommerce/webhook] transition status=${status} order=${orderId} topic=${config.topic}`,
  );

  // Paid/processing cancels any pending abandoned-cart reminder for this shopper.
  if (status === 'processing') {
    try {
      await cancelWooAbandonedCart(ctx.db, {
        storeUrl: ctx.storeUrl,
        phone: extractOrderPhone(ctx.payload),
        email: extractOrderEmail(ctx.payload),
      });
    } catch (err) {
      console.warn('[woocommerce/webhook] cancel abandoned failed:', err);
    }
  }

  // Processing (order_confirmation2): {{1}} name, {{2}} order #, {{3}} items, {{4}} total.
  // Shipped / cancelled / delivered templates use name + order number.
  const templateParams =
    status === 'processing'
      ? (first: string) => [
          first,
          extractOrderNumberPlain(ctx.payload),
          extractOrderItemsSummary(ctx.payload),
          extractOrderGrandTotal(ctx.payload),
        ]
      : (first: string, orderNumber: string) => [first, orderNumber];

  return sendStatusTemplate(ctx, {
    topic: config.topic,
    templateName: ctx.connection[config.templateField],
    templateParams,
    transitionId,
  });
}

/**
 * Only used for pending/on-hold webhooks. Checkout often delivers a stale
 * pending body after the order is already processing — one live read catches that.
 * Mapped statuses never call this, so Processing is not blocked by Woo REST timeouts.
 */
async function refreshPendingOrderPayload(
  ctx: HandlerCtx,
): Promise<{ payload: Record<string, unknown>; fetchFailed: boolean }> {
  if (ctx.payload.id == null) {
    return { payload: ctx.payload, fetchFailed: false };
  }

  const { connection, storeUrl } = ctx;
  if (!connection.consumer_key || !connection.consumer_secret) {
    console.warn(
      `[woocommerce/webhook] no REST keys; using webhook payload status=${extractOrderStatus(ctx.payload)} order=${String(ctx.payload.id)}`,
    );
    return { payload: ctx.payload, fetchFailed: true };
  }

  let consumerKey = '';
  let consumerSecret = '';
  try {
    consumerKey = decrypt(connection.consumer_key);
    consumerSecret = decrypt(connection.consumer_secret);
  } catch (err) {
    console.warn('[woocommerce/webhook] decrypt REST keys failed:', err);
    return { payload: ctx.payload, fetchFailed: true };
  }

  const auth = { storeUrl, consumerKey, consumerSecret };
  let live = await fetchWooOrder(auth, ctx.payload.id as string | number);

  // Checkout may still be flipping pending→processing; brief wait + one more read.
  if (live && !isMappedStatus(extractOrderStatus(live))) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const again = await fetchWooOrder(auth, ctx.payload.id as string | number);
    if (again) live = again;
  }

  if (!live) {
    console.warn(
      `[woocommerce/webhook] live order fetch failed; using webhook payload status=${extractOrderStatus(ctx.payload)} order=${String(ctx.payload.id)}`,
    );
    return { payload: ctx.payload, fetchFailed: true };
  }

  const webhookStatus = extractOrderStatus(ctx.payload);
  const liveStatus = extractOrderStatus(live);
  if (liveStatus && liveStatus !== webhookStatus) {
    console.info(
      `[woocommerce/webhook] refreshed status ${webhookStatus} → ${liveStatus} for order ${String(ctx.payload.id)}`,
    );
  }
  return { payload: live, fetchFailed: false };
}

async function releaseFailedAttempt(
  ctx: HandlerCtx,
  opts: { topic: string; transitionId?: string; orderId: string },
) {
  const { db, accountId, storeUrl } = ctx;
  const eventKey = opts.transitionId ?? opts.orderId;

  const { error: eventErr } = await db
    .from('woocommerce_order_events')
    .delete()
    .eq('store_url', storeUrl)
    .eq('order_event_key', eventKey)
    .eq('topic', opts.topic);
  if (eventErr) {
    console.error('[woocommerce/webhook] release claim failed:', eventErr);
  }

  // Drop the snapshot so a Woo retry can observe the same status again.
  const { error: statusErr } = await db
    .from('woocommerce_order_statuses')
    .delete()
    .eq('account_id', accountId)
    .eq('store_url', storeUrl)
    .eq('order_id', opts.orderId);
  if (statusErr) {
    console.error('[woocommerce/webhook] release status failed:', statusErr);
  }
}

async function sendStatusTemplate(
  ctx: HandlerCtx,
  opts: {
    topic: string;
    transitionId?: string;
    templateName: string | null;
    templateParams: (firstName: string, orderNumber: string) => string[];
  },
) {
  const { db, accountId, storeUrl, payload, templateLanguage } = ctx;
  const orderId = payload.id != null ? String(payload.id) : null;

  if (!opts.templateName) {
    console.warn(
      `[woocommerce/webhook] skip no_template topic=${opts.topic} order=${orderId}`,
    );
    return NextResponse.json({ ok: true, skipped: 'no_template' });
  }

  if (!orderId) {
    return NextResponse.json({ ok: true, skipped: 'no_order_id' });
  }

  const claimed = await claimWooEvent(db, {
    accountId,
    storeUrl,
    topic: opts.topic,
    eventKey: opts.transitionId ?? orderId,
  });
  if (!claimed) {
    console.info(
      `[woocommerce/webhook] skip duplicate topic=${opts.topic} order=${orderId}`,
    );
    return NextResponse.json({ ok: true, skipped: 'duplicate' });
  }

  const phone = extractOrderPhone(payload);
  if (!phone) {
    console.warn(
      `[woocommerce/webhook] skip no_phone topic=${opts.topic} order=${orderId}`,
    );
    await releaseFailedAttempt(ctx, {
      topic: opts.topic,
      transitionId: opts.transitionId,
      orderId,
    });
    return NextResponse.json({ ok: true, skipped: 'no_phone' });
  }

  const name = extractOrderCustomerName(payload);
  const email = extractOrderEmail(payload);
  const orderNumber = extractOrderNumber(payload);
  const first = firstNameFrom(name, email);

  try {
    const result = await sendLifecycleTemplate(db, {
      accountId,
      templateName: opts.templateName,
      templateLanguage,
      phone,
      name,
      templateParams: opts.templateParams(first, orderNumber),
    });
    if (opts.topic === 'order.delivered' && ctx.connection.thank_you_enabled && ctx.connection.thank_you_template_name) {
      await recordDeliveryFollowup(db, {
        accountId,
        platform: 'woocommerce',
        orderId,
        deliveryMessageId: result.whatsappMessageId,
        phone,
        customerName: name,
        templateName: ctx.connection.thank_you_template_name,
        templateLanguage,
        delayHours: ctx.connection.thank_you_delay_hours,
      });
    }
    console.info(
      `[woocommerce/webhook] sent topic=${opts.topic} template=${opts.templateName} order=${orderId}`,
    );
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    await releaseFailedAttempt(ctx, {
      topic: opts.topic,
      transitionId: opts.transitionId,
      orderId,
    });
    throw err;
  }
}
