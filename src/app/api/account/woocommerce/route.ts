// GET / POST / PATCH / DELETE /api/account/woocommerce

import { NextResponse } from 'next/server';

import {
  getCurrentAccount,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { getWooAppUrl, isWooCommerceAvailable } from '@/lib/woocommerce/config';
import { abandonedWebhookToken } from '@/lib/woocommerce/hmac';
import { verifyWooCredentials } from '@/lib/woocommerce/rest-api';
import { normalizeStoreUrl } from '@/lib/woocommerce/store';
import { decrypt, encrypt } from '@/lib/whatsapp/encryption';

const PUBLIC_COLUMNS = [
  'id',
  'store_url',
  'order_template_name',
  'order_template_language',
  'shipped_template_name',
  'delivered_template_name',
  'thank_you_enabled',
  'thank_you_template_name',
  'thank_you_delay_hours',
  'cancelled_template_name',
  'abandoned_template_name',
  'abandoned_template_language',
  'abandoned_delay_hours',
  'back_in_stock_template_name',
  'back_in_stock_template_language',
  'created_at',
  'updated_at',
].join(', ');

const OPTIONAL_TEMPLATE_FIELDS = [
  'shipped_template_name',
  'delivered_template_name',
  'cancelled_template_name',
  'abandoned_template_name',
  'back_in_stock_template_name',
] as const;

function backInStockWebhookUrl(connectionId: string | null): string | null {
  return connectionId
    ? `${getWooAppUrl()}/api/woocommerce/back-in-stock-webhook/${connectionId}`
    : null;
}

function abandonedWebhookUrl(
  connectionId: string | null | undefined,
  webhookSecretPlain?: string | null,
): string | null {
  if (!connectionId) return null;
  const base = `${getWooAppUrl()}/api/woocommerce/abandoned-webhook/${connectionId}`;
  if (!webhookSecretPlain) return base;
  const token = abandonedWebhookToken(connectionId, webhookSecretPlain);
  return `${base}?token=${encodeURIComponent(token)}`;
}

async function loadAbandonedWebhookSecret(
  accountId: string,
  connectionId: string,
): Promise<string | null> {
  const { data } = await supabaseAdmin()
    .from('woocommerce_connections')
    .select('webhook_secret')
    .eq('id', connectionId)
    .eq('account_id', accountId)
    .maybeSingle();
  if (!data?.webhook_secret) return null;
  try {
    return decrypt(data.webhook_secret as string);
  } catch (err) {
    console.error('[woocommerce] decrypt webhook_secret for URL failed:', err);
    return null;
  }
}

async function abandonedWebhookUrlForConnection(
  accountId: string,
  connectionId: string | null | undefined,
): Promise<string | null> {
  if (!connectionId) return null;
  const secret = await loadAbandonedWebhookSecret(accountId, connectionId);
  return abandonedWebhookUrl(connectionId, secret);
}

/** PUBLIC_COLUMNS is a joined string, so Supabase types the row loosely. */
function connectionIdOf(row: unknown): string | null {
  if (!row || typeof row !== 'object') return null;
  const id = (row as { id?: unknown }).id;
  return typeof id === 'string' ? id : null;
}

export async function GET() {
  try {
    const ctx = await getCurrentAccount();

    const { data, error } = await ctx.supabase
      .from('woocommerce_connections')
      .select(PUBLIC_COLUMNS)
      .eq('account_id', ctx.accountId)
      .maybeSingle();

    if (error) {
      console.error('[GET /api/account/woocommerce]', error);
      return NextResponse.json(
        { error: 'Failed to load WooCommerce connection' },
        { status: 500 },
      );
    }

    const connectionId = connectionIdOf(data);
    return NextResponse.json({
      available: isWooCommerceAvailable(),
      connection: data ?? null,
      webhook_url: `${getWooAppUrl()}/api/woocommerce/webhook`,
      back_in_stock_webhook_url: backInStockWebhookUrl(connectionId),
      abandoned_webhook_url: await abandonedWebhookUrlForConnection(
        ctx.accountId,
        connectionId,
      ),
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole('admin');
    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;

    const storeUrl = normalizeStoreUrl(
      typeof body?.store_url === 'string' ? body.store_url : '',
    );
    const consumerKey =
      typeof body?.consumer_key === 'string' ? body.consumer_key.trim() : '';
    const consumerSecret =
      typeof body?.consumer_secret === 'string'
        ? body.consumer_secret.trim()
        : '';
    const webhookSecret =
      typeof body?.webhook_secret === 'string'
        ? body.webhook_secret.trim()
        : '';
    const orderTemplateName =
      typeof body?.order_template_name === 'string' &&
      body.order_template_name.trim()
        ? body.order_template_name.trim()
        : 'order_confirmation';
    const orderTemplateLanguage =
      typeof body?.order_template_language === 'string' &&
      body.order_template_language.trim()
        ? body.order_template_language.trim()
        : 'en';

    if (!storeUrl) {
      return NextResponse.json(
        { error: 'Enter a valid store URL' },
        { status: 400 },
      );
    }
    if (!consumerKey || !consumerSecret) {
      return NextResponse.json(
        { error: 'Consumer key and secret are required' },
        { status: 400 },
      );
    }
    if (!webhookSecret) {
      return NextResponse.json(
        { error: 'Enter the existing WooCommerce webhook secret' },
        { status: 400 },
      );
    }
    const verified = await verifyWooCredentials({
      storeUrl,
      consumerKey,
      consumerSecret,
    });
    if (!verified.ok) {
      return NextResponse.json({ error: verified.error }, { status: 400 });
    }

    const admin = supabaseAdmin();
    const { data: taken } = await admin
      .from('woocommerce_connections')
      .select('account_id')
      .eq('store_url', storeUrl)
      .maybeSingle();
    if (taken && taken.account_id !== ctx.accountId) {
      return NextResponse.json(
        { error: 'This store is already connected to another company' },
        { status: 409 },
      );
    }

    // Webhooks are configured manually in WooCommerce. We only verify the
    // read credentials here and never write webhook settings back to the store.
    const row: Record<string, unknown> = {
      account_id: ctx.accountId,
      store_url: storeUrl,
      consumer_key: encrypt(consumerKey),
      consumer_secret: encrypt(consumerSecret),
      webhook_secret: encrypt(webhookSecret),
      order_template_name: orderTemplateName,
      order_template_language: orderTemplateLanguage,
      webhook_ids: [],
      read_only_polling: false,
      polled_through: null,
      installed_by: ctx.userId,
      updated_at: new Date().toISOString(),
    };

    for (const field of OPTIONAL_TEMPLATE_FIELDS) {
      if (typeof body?.[field] === 'string') {
        const name = body[field].trim();
        row[field] = name || null;
      }
    }
    if (typeof body?.back_in_stock_template_language === 'string') {
      row.back_in_stock_template_language = body.back_in_stock_template_language.trim() || 'en';
    }
    if (typeof body?.thank_you_enabled === 'boolean') row.thank_you_enabled = body.thank_you_enabled;
    if (typeof body?.thank_you_template_name === 'string') row.thank_you_template_name = body.thank_you_template_name.trim() || null;
    if (body?.thank_you_delay_hours !== undefined) {
      const hours = Number(body.thank_you_delay_hours);
      if (!Number.isInteger(hours) || hours < 1 || hours > 720) return NextResponse.json({ error: 'Thank-you delay must be 1–720 hours' }, { status: 400 });
      row.thank_you_delay_hours = hours;
    }
    if (body?.thank_you_enabled === true && !String(body.thank_you_template_name ?? '').trim()) {
      return NextResponse.json({ error: 'Choose a thank-you template before enabling the follow-up' }, { status: 400 });
    }

    const { data, error } = await admin
      .from('woocommerce_connections')
      .upsert(row, { onConflict: 'account_id' })
      .select(PUBLIC_COLUMNS)
      .single();

    if (error) {
      console.error('[POST /api/account/woocommerce]', error);
      return NextResponse.json(
        { error: 'Failed to save WooCommerce connection' },
        { status: 500 },
      );
    }

    return NextResponse.json({
      connection: data,
      webhook_url: `${getWooAppUrl()}/api/woocommerce/webhook`,
      abandoned_webhook_url: abandonedWebhookUrl(
        connectionIdOf(data),
        webhookSecret,
      ),
      back_in_stock_webhook_url: backInStockWebhookUrl(connectionIdOf(data)),
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const ctx = await requireRole('admin');
    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;

    const patch: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (typeof body?.order_template_name === 'string') {
      const name = body.order_template_name.trim();
      if (!name) {
        return NextResponse.json(
          { error: 'order_template_name cannot be empty' },
          { status: 400 },
        );
      }
      patch.order_template_name = name;
    }
    if (typeof body?.order_template_language === 'string') {
      const lang = body.order_template_language.trim();
      if (!lang) {
        return NextResponse.json(
          { error: 'order_template_language cannot be empty' },
          { status: 400 },
        );
      }
      patch.order_template_language = lang;
    }

    for (const field of OPTIONAL_TEMPLATE_FIELDS) {
      if (typeof body?.[field] === 'string') {
        const name = body[field].trim();
        patch[field] = name || null;
      }
    }
    if (typeof body?.thank_you_enabled === 'boolean') patch.thank_you_enabled = body.thank_you_enabled;
    if (typeof body?.thank_you_template_name === 'string') patch.thank_you_template_name = body.thank_you_template_name.trim() || null;
    if (body?.thank_you_delay_hours !== undefined) {
      const hours = Number(body.thank_you_delay_hours);
      if (!Number.isInteger(hours) || hours < 1 || hours > 720) return NextResponse.json({ error: 'Thank-you delay must be 1–720 hours' }, { status: 400 });
      patch.thank_you_delay_hours = hours;
    }
    if (body?.thank_you_enabled === true && !String(body.thank_you_template_name ?? '').trim()) {
      return NextResponse.json({ error: 'Choose a thank-you template before enabling the follow-up' }, { status: 400 });
    }

    if (typeof body?.abandoned_template_language === 'string') {
      const lang = body.abandoned_template_language.trim();
      if (!lang) {
        return NextResponse.json(
          { error: 'abandoned_template_language cannot be empty' },
          { status: 400 },
        );
      }
      patch.abandoned_template_language = lang;
    }

    if (typeof body?.back_in_stock_template_language === 'string') {
      const lang = body.back_in_stock_template_language.trim();
      if (!lang) return NextResponse.json({ error: 'back_in_stock_template_language cannot be empty' }, { status: 400 });
      patch.back_in_stock_template_language = lang;
    }

    if (
      body?.abandoned_delay_hours !== undefined &&
      body?.abandoned_delay_hours !== null
    ) {
      const delay = Math.floor(Number(body.abandoned_delay_hours));
      if (!Number.isFinite(delay) || delay < 0 || delay > 168) {
        return NextResponse.json(
          { error: 'abandoned_delay_hours must be 0–168' },
          { status: 400 },
        );
      }
      patch.abandoned_delay_hours = delay;
    }

    if (typeof body?.webhook_secret === 'string' && body.webhook_secret.trim()) {
      patch.webhook_secret = encrypt(body.webhook_secret.trim());
    }

    // Webhook delivery replaces the old polling mode on save.
    patch.read_only_polling = false;

    if (Object.keys(patch).length === 2) {
      return NextResponse.json(
        { error: 'Nothing to update' },
        { status: 400 },
      );
    }

    const { data, error } = await ctx.supabase
      .from('woocommerce_connections')
      .update(patch)
      .eq('account_id', ctx.accountId)
      .select(PUBLIC_COLUMNS)
      .maybeSingle();

    if (error) {
      console.error('[PATCH /api/account/woocommerce]', error);
      return NextResponse.json(
        { error: 'Failed to update WooCommerce connection' },
        { status: 500 },
      );
    }
    if (!data) {
      return NextResponse.json(
        { error: 'No WooCommerce connection for this company' },
        { status: 404 },
      );
    }

    return NextResponse.json({
      connection: data,
      back_in_stock_webhook_url: backInStockWebhookUrl(connectionIdOf(data)),
      abandoned_webhook_url: await abandonedWebhookUrlForConnection(
        ctx.accountId,
        connectionIdOf(data),
      ),
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function DELETE() {
  try {
    const ctx = await requireRole('admin');
    const { error } = await ctx.supabase
      .from('woocommerce_connections')
      .delete()
      .eq('account_id', ctx.accountId);

    if (error) {
      console.error('[DELETE /api/account/woocommerce]', error);
      return NextResponse.json(
        { error: 'Failed to disconnect WooCommerce' },
        { status: 500 },
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
