import type { SupabaseClient } from '@supabase/supabase-js';

import type { TemplateButton } from '@/types';
import { fetchShopifyOrder } from './admin-api';
import {
  extractOrderCustomerName,
  extractOrderNumber,
  extractOrderPhone,
} from './order';
import {
  createTrackedOutboundLink,
  type TrackedLinkSourceKind,
} from '@/lib/tracking/tracked-links';
import { SITE_URL } from '@/lib/site';
import { resolveConversationByPhone } from '@/lib/whatsapp/resolve-conversation';
import {
  sendMessageToConversation,
  SendMessageError,
} from '@/lib/whatsapp/send-message';
import {
  buttonParamsForCopyCode,
  buttonParamsForDynamicUrls,
} from '@/lib/whatsapp/template-url-button';
import { extractVariableIndices } from '@/lib/whatsapp/template-validators';

export type ShopifyConnectionRow = {
  account_id: string;
  access_token?: string | null;
  order_template_language?: string | null;
  shipped_template_name?: string | null;
  out_for_delivery_template_name?: string | null;
  delivered_template_name?: string | null;
  cancelled_template_name?: string | null;
  payment_failed_template_name?: string | null;
};

/** Claim once per (shop, topic, eventKey). Returns false if duplicate. */
export async function claimShopifyEvent(
  db: SupabaseClient,
  params: {
    accountId: string;
    shopDomain: string;
    topic: string;
    eventKey: string;
  },
): Promise<boolean> {
  const { error } = await db.from('shopify_order_events').insert({
    account_id: params.accountId,
    shop_domain: params.shopDomain,
    shopify_order_id: params.eventKey,
    topic: params.topic,
  });
  if (error) {
    if (error.code === '23505') return false;
    console.error('[shopify] claim event:', error);
    throw error;
  }
  return true;
}

export async function resolveOrderContact(
  shop: string,
  accessToken: string,
  orderId: string | number | null | undefined,
  fallback?: Record<string, unknown> | null,
): Promise<{
  phone: string | null;
  name: string | null;
  orderNumber: string;
  order: Record<string, unknown> | null;
}> {
  let order = fallback ?? null;
  if ((!order || !extractOrderPhone(order)) && orderId != null) {
    order = await fetchShopifyOrder(shop, accessToken, orderId);
  }

  if (!order) {
    return { phone: null, name: null, orderNumber: 'order', order: null };
  }

  return {
    phone: extractOrderPhone(order),
    name: extractOrderCustomerName(order),
    orderNumber: extractOrderNumber(order),
    order,
  };
}

export function firstNameFrom(name: string | null, email?: string | null): string {
  if (name?.trim()) return name.trim().split(/\s+/)[0] || 'there';
  if (email?.trim()) return email.trim();
  return 'there';
}

/** True when Shopify carrier looks like India Post / Speed Post. */
export function isIndiaPostCarrier(company: string | null | undefined): boolean {
  if (!company?.trim()) return false;
  const c = company.trim().toLowerCase();
  return (
    c.includes('india post') ||
    c.includes('indiapost') ||
    c.includes('indian post') ||
    c.includes('speed post') ||
    c.includes('department of posts') ||
    c === 'dop'
  );
}

/**
 * India Post consignment tracker. Used when Shopify only sends a number
 * (Add tracking modal) and no tracking_url.
 */
export function buildIndiaPostTrackingUrl(trackingNumber: string): string {
  const n = trackingNumber.trim();
  return `https://www.indiapost.gov.in/_layouts/15/dop.portal.tracking/trackconsignment.aspx?consignmentnumber=${encodeURIComponent(n)}`;
}

export type FulfillmentTracking = {
  /** Prefer the consignment / tracking number for body + copy page. */
  display: string;
  /** Shopify carrier / tracking company (e.g. India Post). */
  carrier: string | null;
  /** http(s) URL for the WhatsApp Track button, if resolvable. */
  destinationUrl: string | null;
};

/**
 * Body params for order_shipped.
 * - 4+ vars: {{1}} name, {{2}} order, {{3}} courier, {{4}} tracking
 * - 3 vars (legacy): {{1}} name, {{2}} order, {{3}} tracking
 */
export function buildOrderShippedBodyParams(params: {
  firstName: string;
  orderNumber: string;
  carrier: string | null | undefined;
  trackingNumber: string;
  bodyVariableCount: number;
}): string[] {
  const tracking =
    params.trackingNumber.trim() || 'your tracking number';
  const courier = params.carrier?.trim() || 'your courier';
  if (params.bodyVariableCount >= 4) {
    return [params.firstName, params.orderNumber, courier, tracking];
  }
  return [params.firstName, params.orderNumber, tracking];
}

export function bodyVariableCountFromText(bodyText: string | null | undefined): number {
  const indices = extractVariableIndices(bodyText ?? '');
  if (indices.length === 0) return 0;
  return Math.max(...indices);
}

/**
 * Resolve display text + Track-button URL from a Shopify fulfillment payload.
 * When the merchant picks India Post and only enters a tracking ID, we build
 * the India Post tracker URL so the customer can open it from WhatsApp.
 */
export function resolveFulfillmentTracking(
  fulfillment: Record<string, unknown>,
): FulfillmentTracking {
  const number =
    typeof fulfillment.tracking_number === 'string'
      ? fulfillment.tracking_number.trim()
      : '';
  const company =
    typeof fulfillment.tracking_company === 'string'
      ? fulfillment.tracking_company.trim()
      : '';

  let destinationUrl: string | null = null;
  if (
    typeof fulfillment.tracking_url === 'string' &&
    fulfillment.tracking_url.trim()
  ) {
    destinationUrl = fulfillment.tracking_url.trim();
  } else {
    const urls = fulfillment.tracking_urls;
    if (Array.isArray(urls) && typeof urls[0] === 'string' && urls[0].trim()) {
      destinationUrl = urls[0].trim();
    }
  }

  if (!destinationUrl && number && isIndiaPostCarrier(company)) {
    destinationUrl = buildIndiaPostTrackingUrl(number);
  }

  // Bare number that already looks like a URL shouldn't happen; prefer number for body.
  const display =
    number ||
    destinationUrl ||
    'your tracking link';

  return {
    display,
    carrier: company || null,
    destinationUrl,
  };
}

/** @deprecated Prefer resolveFulfillmentTracking — kept for claim-key callers. */
export function extractTrackingUrl(
  fulfillment: Record<string, unknown>,
): string {
  const resolved = resolveFulfillmentTracking(fulfillment);
  return resolved.destinationUrl || resolved.display;
}

/** True when Shopify gave a real tracking number or URL (not the placeholder). */
export function hasUsableTracking(tracking: string): boolean {
  const t = tracking.trim();
  return t.length > 0 && t !== 'your tracking link';
}

/**
 * Idempotency key for "customer already notified about this tracking
 * on this fulfillment" — used by fulfillments/create + update.
 */
export function trackingNotifyEventKey(
  fulfillmentId: string,
  tracking: string,
): string | null {
  if (!hasUsableTracking(tracking)) return null;
  const normalized = tracking.trim().toLowerCase().replace(/\s+/g, '');
  const truncated =
    normalized.length > 180 ? normalized.slice(0, 180) : normalized;
  return `${fulfillmentId}:${truncated}`;
}

async function loadTemplateRow(
  db: SupabaseClient,
  accountId: string,
  templateName: string,
  language: string,
): Promise<{ buttons: TemplateButton[] | null; bodyText: string | null }> {
  const { data } = await db
    .from('message_templates')
    .select('buttons, body_text')
    .eq('account_id', accountId)
    .eq('name', templateName)
    .eq('language', language)
    .maybeSingle();
  let row = data;
  if (!row && language !== 'en_US') {
    const { data: fallback } = await db
      .from('message_templates')
      .select('buttons, body_text')
      .eq('account_id', accountId)
      .eq('name', templateName)
      .eq('language', 'en_US')
      .maybeSingle();
    row = fallback;
  }
  if (!row) {
    const { data: anyLang } = await db
      .from('message_templates')
      .select('buttons, body_text')
      .eq('account_id', accountId)
      .eq('name', templateName)
      .limit(1)
      .maybeSingle();
    row = anyLang;
  }
  const buttons = row?.buttons;
  return {
    buttons: Array.isArray(buttons) ? (buttons as TemplateButton[]) : null,
    bodyText: typeof row?.body_text === 'string' ? row.body_text : null,
  };
}

async function loadTemplateButtons(
  db: SupabaseClient,
  accountId: string,
  templateName: string,
  language: string,
): Promise<TemplateButton[] | null> {
  const row = await loadTemplateRow(db, accountId, templateName, language);
  return row.buttons;
}

export async function getTemplateBodyVariableCount(
  db: SupabaseClient,
  accountId: string,
  templateName: string,
  language: string,
): Promise<number> {
  const row = await loadTemplateRow(db, accountId, templateName, language);
  return bodyVariableCountFromText(row.bodyText);
}

function buttonUsesTrackedShortLink(buttons: TemplateButton[] | null): boolean {
  if (!buttons?.length) return false;
  const sitePrefix = `${SITE_URL.replace(/\/+$/, '')}/l/`;
  return buttons.some(
    (b) =>
      b.type === 'URL' &&
      typeof b.url === 'string' &&
      (b.url.includes('/l/{{1}}') || b.url.startsWith(`${sitePrefix}{{1}}`)),
  );
}

/**
 * Resolve a Shopify tracking value for a WhatsApp URL button.
 * Meta locks the button domain, so carrier links (India Post, etc.)
 * are wrapped through `/l/{code}` when the template button uses our
 * short-link base.
 */
export async function resolveShippedButtonDestination(
  db: SupabaseClient,
  params: {
    accountId: string;
    tracking: string;
    buttons: TemplateButton[] | null;
    label?: string;
    sourceKind?: TrackedLinkSourceKind;
    /** Bare tracking ID for the /l/{code} copy landing page. */
    displayCode?: string | null;
  },
): Promise<string | null> {
  const tracking = params.tracking.trim();
  if (!tracking || tracking === 'your tracking link') return null;
  if (!/^https?:\/\//i.test(tracking)) return null;

  if (buttonUsesTrackedShortLink(params.buttons)) {
    const { trackedUrl } = await createTrackedOutboundLink(db, {
      accountId: params.accountId,
      destinationUrl: tracking,
      label: params.label ?? 'Order tracking',
      sourceKind: params.sourceKind ?? 'order_shipped',
      displayCode: params.displayCode,
    });
    return trackedUrl;
  }

  return tracking;
}

export async function sendLifecycleTemplate(
  db: SupabaseClient,
  params: {
    accountId: string;
    templateName: string;
    templateLanguage: string;
    phone: string;
    name: string | null;
    templateParams: string[];
    /** Full URL for dynamic URL buttons (e.g. tracking / retry). */
    buttonDestinationUrl?: string | null;
    buttonLabel?: string;
    buttonSourceKind?: TrackedLinkSourceKind;
    /** Per-send value for COPY_CODE buttons (e.g. tracking number). */
    copyCode?: string | null;
  },
): Promise<{ conversationId: string; contactCreated: boolean; whatsappMessageId: string }> {
  const resolved = await resolveConversationByPhone(
    db,
    params.accountId,
    params.phone,
    params.name,
  );

  const language = params.templateLanguage || 'en';
  const needsButtons =
    Boolean(params.buttonDestinationUrl?.trim()) ||
    Boolean(params.copyCode?.trim());
  const templateRow = needsButtons
    ? await loadTemplateRow(
        db,
        params.accountId,
        params.templateName,
        language,
      )
    : { buttons: null as TemplateButton[] | null, bodyText: null as string | null };
  const buttons = templateRow.buttons;

  let buttonUrl = params.buttonDestinationUrl?.trim() || null;
  if (buttonUrl && buttons) {
    buttonUrl = await resolveShippedButtonDestination(db, {
      accountId: params.accountId,
      tracking: buttonUrl,
      buttons,
      label: params.buttonLabel,
      sourceKind: params.buttonSourceKind,
      displayCode: params.copyCode,
    });
  }

  const buttonParams: Record<number, string> = {
    ...(buttonUrl ? buttonParamsForDynamicUrls(buttons, buttonUrl) : {}),
    ...(params.copyCode?.trim()
      ? buttonParamsForCopyCode(buttons, params.copyCode)
      : {}),
  };

  const body = params.templateParams;
  const sent = await sendMessageToConversation(db, params.accountId, {
    conversationId: resolved.conversationId,
    messageType: 'template',
    templateName: params.templateName,
    templateLanguage: language,
    templateParams: body,
    templateMessageParams: {
      body,
      ...(Object.keys(buttonParams).length > 0 ? { buttonParams } : {}),
    },
  });
  return {
    conversationId: resolved.conversationId,
    contactCreated: resolved.contactCreated,
    whatsappMessageId: sent.whatsappMessageId,
  };
}

export { SendMessageError };
