import { NextResponse } from 'next/server';

import { supabaseAdmin } from '@/lib/flows/admin-client';
import { verifyWooWebhookSignature } from '@/lib/woocommerce/hmac';
import { claimWooEvent } from '@/lib/woocommerce/lifecycle';
import { backInStockImageUrl } from '@/lib/woocommerce/back-in-stock-image';
import { uploadBackInStockImage } from '@/lib/woocommerce/back-in-stock-media';
import { backInStockEventKey } from '@/lib/woocommerce/back-in-stock-event';
import { buttonParamsForDynamicUrls } from '@/lib/whatsapp/template-url-button';
import { decrypt } from '@/lib/whatsapp/encryption';
import { resolveConversationByPhone } from '@/lib/whatsapp/resolve-conversation';
import { sendMessageToConversation } from '@/lib/whatsapp/send-message';
import type { TemplateButton } from '@/types';

type Context = { params: Promise<{ connectionId: string }> };

function field(payload: Record<string, unknown>, key: string): string {
  const value = payload[key];
  return typeof value === 'string' || typeof value === 'number'
    ? String(value).trim()
    : '';
}

export async function POST(request: Request, { params }: Context) {
  const { connectionId } = await params;
  const deliveryId = request.headers.get('x-wc-webhook-delivery-id') ?? undefined;
  const logContext: { productId?: string; eventKey?: string } = {};
  const log = (outcome: string, status: number, details?: Record<string, unknown>) => {
    const entry = {
      connectionId,
      ...(deliveryId ? { deliveryId } : {}),
      ...logContext,
      outcome,
      status,
      ...details,
    };
    const line = `[woocommerce/back-in-stock] ${JSON.stringify(entry)}`;
    if (status >= 500) console.error(line);
    else if (status >= 400) console.warn(line);
    else console.info(line);
  };
  log('received', 200);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(connectionId)) {
    log('invalid_connection_id', 400);
    return NextResponse.json({ error: 'Invalid connection ID' }, { status: 400 });
  }

  const db = supabaseAdmin();
  const { data: connection, error: connectionError } = await db
    .from('woocommerce_connections')
    .select('account_id, store_url, webhook_secret, back_in_stock_template_name, back_in_stock_template_language')
    .eq('id', connectionId)
    .maybeSingle();
  if (connectionError) {
    log('connection_lookup_failed', 500, { code: connectionError.code });
    return NextResponse.json({ error: 'Connection lookup failed' }, { status: 500 });
  }
  if (!connection) {
    log('unknown_connection', 404);
    return NextResponse.json({ error: 'Unknown connection' }, { status: 404 });
  }

  let secret: string;
  try {
    secret = decrypt(connection.webhook_secret);
  } catch {
    log('connection_secret_unavailable', 500);
    return NextResponse.json({ error: 'Connection secret unavailable' }, { status: 500 });
  }
  const rawBody = await request.text();
  if (!verifyWooWebhookSignature(rawBody, request.headers.get('x-wc-webhook-signature'), secret)) {
    log('invalid_signature', 401);
    return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 401 });
  }

  let payload: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid payload');
    payload = parsed as Record<string, unknown>;
  } catch {
    log('invalid_json', 400);
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  logContext.productId = field(payload, 'product_id') || undefined;
  if (field(payload, 'status').toLowerCase() !== 'mailsent') {
    log('skipped_not_mailsent', 200, { payloadStatus: field(payload, 'status') });
    return NextResponse.json({ ok: true, skipped: 'not_mailsent' });
  }
  log('mailsent_received', 200);
  if (!deliveryId) {
    log('missing_delivery_id', 400);
    return NextResponse.json({ error: 'Missing WooCommerce delivery ID' }, { status: 400 });
  }
  const templateName = connection.back_in_stock_template_name?.trim();
  if (!templateName) {
    log('template_not_configured', 503);
    return NextResponse.json({ error: 'Back-in-stock template is not configured' }, { status: 503 });
  }

  const phone = field(payload, 'phone');
  const productName = field(payload, 'product_name');
  const productLink = field(payload, 'product_link');
  const name = field(payload, 'name');
  const email = field(payload, 'email');
  const productId = field(payload, 'product_id');
  const variationId = field(payload, 'variation_id');
  const subscribedDate = field(payload, 'subscribed_date');
  if (!phone || !productName || !productLink || !productId || !subscribedDate || (!email && !name)) {
    log('missing_details', 400, {
      missing: [
        !phone && 'phone', !productName && 'product_name', !productLink && 'product_link',
        !productId && 'product_id', !subscribedDate && 'subscribed_date',
        !email && !name && 'subscriber_identity',
      ].filter(Boolean),
    });
    return NextResponse.json({ error: 'Missing subscriber or product details' }, { status: 400 });
  }
  let destination: URL;
  try {
    destination = new URL(productLink);
    if (destination.protocol !== 'https:' && destination.protocol !== 'http:') throw new Error('Invalid protocol');
    if (destination.origin !== new URL(connection.store_url).origin) throw new Error('Wrong store');
  } catch {
    log('invalid_product_link', 400);
    return NextResponse.json({ error: 'Invalid product link' }, { status: 400 });
  }

  const requestedLanguage = connection.back_in_stock_template_language || 'en';
  const { data: exactTemplate, error: templateError } = await db
    .from('message_templates')
    .select('buttons, header_type, language')
    .eq('account_id', connection.account_id)
    .eq('name', templateName)
    .eq('language', requestedLanguage)
    .maybeSingle();
  if (templateError) {
    log('template_lookup_failed', 500, { code: templateError.code });
    return NextResponse.json({ error: 'Template lookup failed' }, { status: 500 });
  }
  let template = exactTemplate;
  if (!template) {
    // The template editor defaults to en_US, while WooCommerce settings
    // may use en. Send using the language Meta actually approved.
    const { data: alternateTemplate, error: alternateError } = await db
      .from('message_templates')
      .select('buttons, header_type, language')
      .eq('account_id', connection.account_id)
      .eq('name', templateName)
      .eq('language', requestedLanguage === 'en' ? 'en_US' : 'en')
      .maybeSingle();
    if (alternateError) {
      log('template_lookup_failed', 500, { code: alternateError.code });
      return NextResponse.json({ error: 'Template lookup failed' }, { status: 500 });
    }
    template = alternateTemplate;
  }
  if (!template) {
    log('template_not_found', 503, { templateName, requestedLanguage });
    return NextResponse.json({ error: 'Template not found in ReplyFlow; sync it from Meta' }, { status: 503 });
  }
  const language = template.language;
  if (language !== requestedLanguage) {
    log('template_language_fallback', 200, { templateName, requestedLanguage, language });
  }
  const imageUrl = backInStockImageUrl(payload.product_image);
  if (template.header_type === 'image' && !imageUrl) {
    log('invalid_product_image', 400);
    return NextResponse.json({ error: 'Image template requires a valid product_image URL' }, { status: 400 });
  }
  const buttons = Array.isArray(template.buttons) ? template.buttons as TemplateButton[] : [];
  const buttonParams = buttonParamsForDynamicUrls(buttons, destination.href);
  if (Object.keys(buttonParams).length === 0) {
    log('dynamic_button_missing', 503, { templateName });
    return NextResponse.json({ error: 'Template needs a dynamic View Product URL button' }, { status: 503 });
  }

  // The notifier exposes only a date (without time) for subscribed_date.
  // Include WooCommerce's delivery ID so a new same-day subscription can send.
  const eventKey = backInStockEventKey({
    deliveryId,
    email,
    phone,
    productId,
    variationId,
    subscribedDate,
  });
  logContext.eventKey = eventKey.slice(0, 12);
  const topic = 'subscriber.mailsent';
  try {
    const claimed = await claimWooEvent(db, {
      accountId: connection.account_id,
      storeUrl: connection.store_url,
      topic,
      eventKey,
    });
    if (!claimed) {
      log('skipped_duplicate', 200);
      return NextResponse.json({ ok: true, skipped: 'duplicate' });
    }
  } catch {
    log('claim_failed', 500);
    return NextResponse.json({ error: 'Could not claim notification' }, { status: 500 });
  }

  try {
    const conversation = await resolveConversationByPhone(db, connection.account_id, phone, name);
    let headerMediaId: string | undefined;
    if (template.header_type === 'image' && imageUrl) {
      const { data: config, error: configError } = await db
        .from('whatsapp_config')
        .select('phone_number_id, access_token')
        .eq('account_id', connection.account_id)
        .single();
      if (configError || !config) throw new Error('WhatsApp configuration unavailable for image upload');
      headerMediaId = await uploadBackInStockImage({
        imageUrl,
        phoneNumberId: config.phone_number_id,
        accessToken: decrypt(config.access_token),
      });
      log('product_image_uploaded', 200, { mediaId: headerMediaId });
    }
    const sent = await sendMessageToConversation(db, connection.account_id, {
      conversationId: conversation.conversationId,
      messageType: 'template',
      templateName,
      templateLanguage: language,
      templateParams: [name.split(/\s+/)[0] || 'there', productName],
      templateMessageParams: {
        body: [name.split(/\s+/)[0] || 'there', productName],
        buttonParams,
        ...(headerMediaId ? { headerMediaId } : {}),
      },
    });
    log('sent', 200, {
      templateName,
      language,
      hasImageHeader: template.header_type === 'image',
      whatsappMessageId: sent.whatsappMessageId,
    });
    return NextResponse.json({ ok: true, sent: true });
  } catch (error) {
    const { error: releaseError } = await db.from('woocommerce_order_events')
      .delete()
      .eq('store_url', connection.store_url)
      .eq('topic', topic)
      .eq('order_event_key', eventKey);
    if (releaseError) log('claim_release_failed', 500, { code: releaseError.code });
    log('send_failed', 500, {
      errorType: error instanceof Error ? error.name : 'unknown',
      errorCode: error && typeof error === 'object' && 'code' in error ? String(error.code) : undefined,
    });
    return NextResponse.json({ error: 'WhatsApp send failed' }, { status: 500 });
  }
}
