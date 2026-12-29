// POST /api/woocommerce/abandoned-webhook/[connectionId]
// Cart Abandonment Recovery for WooCommerce plugin → schedule WhatsApp.

import { NextResponse } from 'next/server';

import { supabaseAdmin } from '@/lib/flows/admin-client';
import {
  processDueWooAbandonedCarts,
  upsertWooAbandonedCartReminder,
} from '@/lib/woocommerce/abandoned';
import {
  extractAbandonedCheckoutUrl,
  extractAbandonedEmail,
  extractAbandonedExternalId,
  extractAbandonedItemCount,
  extractAbandonedOrderStatus,
  extractAbandonedPhone,
  extractAbandonedProductNames,
} from '@/lib/woocommerce/cart-abandonment';
import { getWooAppUrl } from '@/lib/woocommerce/config';
import {
  verifyAbandonedWebhookToken,
  verifyWooWebhookSignature,
} from '@/lib/woocommerce/hmac';
import { parseMultipartFormData } from '@/lib/woocommerce/multipart';
import { normalizeStoreUrl } from '@/lib/woocommerce/store';
import { decrypt } from '@/lib/whatsapp/encryption';

/** Plugin "Trigger Sample" may run from the WP admin browser (CORS). */
function corsHeaders(request: Request): HeadersInit {
  const origin = request.headers.get('origin') ?? '*';
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS, GET',
    'Access-Control-Allow-Headers':
      'Content-Type, Accept, X-WC-Webhook-Signature, X-WACRM-Webhook-Token',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function providedAbandonedToken(request: Request): string | null {
  const header =
    request.headers.get('x-wacrm-webhook-token') ??
    request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ??
    null;
  if (header?.trim()) return header.trim();
  try {
    return new URL(request.url).searchParams.get('token');
  } catch {
    return null;
  }
}

function jsonWithCors(
  request: Request,
  body: unknown,
  init?: { status?: number },
) {
  return NextResponse.json(body, {
    status: init?.status ?? 200,
    headers: corsHeaders(request),
  });
}

function parseJsonOrUrlEncoded(
  rawBody: string,
  contentType: string,
): { payload: Record<string, unknown>; parseError?: string } {
  if (!rawBody.trim()) return { payload: {} };
  try {
    if (contentType.includes('application/x-www-form-urlencoded')) {
      return {
        payload: Object.fromEntries(new URLSearchParams(rawBody).entries()),
      };
    }
    const parsed = JSON.parse(rawBody) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { payload: parsed as Record<string, unknown> };
    }
    return { payload: {}, parseError: 'json_not_object' };
  } catch (err) {
    return {
      payload: {},
      parseError: err instanceof Error ? err.message : 'parse_failed',
    };
  }
}

async function readPayload(request: Request): Promise<{
  payload: Record<string, unknown>;
  parseError?: string;
  rawLen: number;
}> {
  const contentType = request.headers.get('content-type') ?? '';
  const rawBody = await request.text();

  // Cart Abandonment Recovery "Trigger Sample" posts multipart/form-data
  // from the browser (geckoformboundary…).
  if (contentType.includes('multipart/form-data')) {
    const payload = parseMultipartFormData(rawBody, contentType);
    return {
      payload,
      parseError: Object.keys(payload).length
        ? undefined
        : 'multipart_parse_failed',
      rawLen: rawBody.length,
    };
  }

  const parsed = parseJsonOrUrlEncoded(rawBody, contentType);
  return { ...parsed, rawLen: rawBody.length };
}

export async function OPTIONS(request: Request) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(request) });
}

/** Easy browser check that the URL (with UUID) is correct. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ connectionId: string }> },
) {
  const { connectionId } = await params;
  if (!connectionId || !/^[0-9a-f-]{36}$/i.test(connectionId)) {
    return jsonWithCors(
      request,
      {
        ok: false,
        error:
          'URL is missing the connection id. Copy the full Abandoned cart webhook URL from ReplyFlow Settings → WooCommerce (must end with a UUID).',
      },
      { status: 400 },
    );
  }

  const db = supabaseAdmin();
  const { data } = await db
    .from('woocommerce_connections')
    .select('id, webhook_secret')
    .eq('id', connectionId)
    .maybeSingle();

  if (!data) {
    return jsonWithCors(
      request,
      { ok: false, error: 'Unknown connection id' },
      { status: 404 },
    );
  }

  // GET is only a URL health check — require the same token as POST so
  // knowing the UUID alone does not confirm a live connection.
  let secret = '';
  try {
    secret = decrypt(data.webhook_secret as string);
  } catch {
    return jsonWithCors(
      request,
      { ok: false, error: 'Connection secret unavailable' },
      { status: 503 },
    );
  }
  if (
    !verifyAbandonedWebhookToken(
      connectionId,
      secret,
      providedAbandonedToken(request),
    )
  ) {
    return jsonWithCors(
      request,
      { ok: false, error: 'Invalid or missing token' },
      { status: 401 },
    );
  }

  return jsonWithCors(request, {
    ok: true,
    message:
      'Abandoned webhook URL is valid. Use POST from the Cart Abandonment plugin.',
    connection_id: connectionId,
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ connectionId: string }> },
) {
  try {
    if (!getWooAppUrl()) {
      return jsonWithCors(request, { error: 'not configured' }, { status: 503 });
    }

    const { connectionId } = await params;
    console.info(
      `[woocommerce/abandoned-webhook] POST connectionId=${connectionId} content-type=${request.headers.get('content-type') ?? '(none)'}`,
    );

    if (!connectionId || !/^[0-9a-f-]{36}$/i.test(connectionId)) {
      console.warn(
        `[woocommerce/abandoned-webhook] invalid connection id in URL: "${connectionId}"`,
      );
      return jsonWithCors(
        request,
        {
          error: 'Invalid connection',
          hint: 'Paste the full URL from ReplyFlow Settings (…/abandoned-webhook/<uuid>).',
        },
        { status: 400 },
      );
    }

    const db = supabaseAdmin();
    const { data: connection, error: connErr } = await db
      .from('woocommerce_connections')
      .select(
        'id, account_id, store_url, abandoned_template_name, abandoned_delay_hours, webhook_secret',
      )
      .eq('id', connectionId)
      .maybeSingle();

    if (connErr) {
      console.error('[woocommerce/abandoned-webhook] load:', connErr);
      return jsonWithCors(request, { error: 'db' }, { status: 500 });
    }
    if (!connection) {
      return jsonWithCors(request, { error: 'Unknown connection' }, { status: 404 });
    }

    let webhookSecret = '';
    try {
      webhookSecret = decrypt(connection.webhook_secret as string);
    } catch (err) {
      console.error('[woocommerce/abandoned-webhook] decrypt secret failed:', err);
      return jsonWithCors(request, { error: 'bad_secret' }, { status: 503 });
    }

    // Prefer Woo HMAC when the plugin sends it; otherwise require the
    // URL/header token derived from the same webhook secret.
    const rawForSig = await request
      .clone()
      .text()
      .catch(() => '');
    const wooSig = request.headers.get('x-wc-webhook-signature');
    const tokenOk = verifyAbandonedWebhookToken(
      connectionId,
      webhookSecret,
      providedAbandonedToken(request),
    );
    const hmacOk = verifyWooWebhookSignature(rawForSig, wooSig, webhookSecret);
    if (!tokenOk && !hmacOk) {
      console.warn(
        `[woocommerce/abandoned-webhook] auth failed connection=${connectionId}`,
      );
      return jsonWithCors(request, { error: 'Unauthorized' }, { status: 401 });
    }

    const { payload, parseError, rawLen } = await readPayload(request);

    if (parseError) {
      console.warn(
        `[woocommerce/abandoned-webhook] body parse soft-fail (${parseError}) connection=${connectionId}`,
      );
    }

    // Plugin "Trigger Sample" / empty pings — still OK so the plugin shows success.
    if (!payload || Object.keys(payload).length === 0) {
      console.info(
        `[woocommerce/abandoned-webhook] empty/sample ping connection=${connectionId} raw_len=${rawLen}`,
      );
      return jsonWithCors(request, {
        ok: true,
        ping: true,
        parseError: parseError ?? null,
      });
    }

    const storeUrl =
      normalizeStoreUrl(connection.store_url as string) ??
      (connection.store_url as string);

    const phone = extractAbandonedPhone(payload);
    const email = extractAbandonedEmail(payload);
    // Log only non-PII diagnostics — never phone/email/name/checkout URL.
    console.info(
      `[woocommerce/abandoned-webhook] received connection=${connectionId} store=${storeUrl}`,
      {
        order_status: extractAbandonedOrderStatus(payload) || '(none)',
        external_id: extractAbandonedExternalId(payload),
        has_phone: Boolean(phone),
        has_email: Boolean(email),
        has_checkout_url: Boolean(extractAbandonedCheckoutUrl(payload)),
        item_count: extractAbandonedItemCount(payload),
        product_name_count: extractAbandonedProductNames(payload)?.length ?? 0,
        payload_key_count: Object.keys(payload).length,
      },
    );

    // Same pattern as Woo order webhooks: plugin POSTs here → store + send
    // on this request. The Cart Abandonment plugin already waited for cut-off.
    const result = await upsertWooAbandonedCartReminder(db, {
      accountId: connection.account_id as string,
      storeUrl,
      payload,
      delayHours: 0,
    });

    let send: { processed: number; sent: number; skipped: number } | null =
      null;
    if (result.scheduled) {
      try {
        send = await processDueWooAbandonedCarts(
          db,
          5,
          connection.account_id as string,
        );
      } catch (sendErr) {
        console.error(
          '[woocommerce/abandoned-webhook] send failed:',
          sendErr,
        );
      }
    }

    console.info(
      `[woocommerce/abandoned-webhook] result connection=${connectionId}`,
      { ...result, send },
    );

    return jsonWithCors(request, {
      ok: true,
      has_phone: Boolean(phone),
      has_email: Boolean(email),
      ...result,
      send,
    });
  } catch (err) {
    console.error('[woocommerce/abandoned-webhook]', err);
    return jsonWithCors(request, { error: 'Internal error' }, { status: 500 });
  }
}
