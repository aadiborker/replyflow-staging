import type { SupabaseClient } from '@supabase/supabase-js';

import type { TemplateButton } from '@/types';
import { resolveConversationByPhone } from '@/lib/whatsapp/resolve-conversation';
import {
  sendMessageToConversation,
  SendMessageError,
} from '@/lib/whatsapp/send-message';
import { resolveShippedButtonDestination } from '@/lib/shopify/lifecycle';
import { createTrackedOutboundLink } from '@/lib/tracking/tracked-links';
import { buttonParamsForDynamicUrls } from '@/lib/whatsapp/template-url-button';
import {
  hasAnyUtm,
  parseUtmFromUrl,
  upsertAttributedOrder,
} from '@/lib/tracking/order-attribution';
import {
  CAMPCO_WHATSAPP_UTM,
  campcoAbandonedCheckoutUrl,
} from '@/lib/tracking/utm';

import {
  extractAbandonedCartTotal,
  extractAbandonedCheckoutUrl,
  extractAbandonedCouponCode,
  extractAbandonedCustomerName,
  extractAbandonedEmail,
  extractAbandonedExternalId,
  extractAbandonedItemCount,
  extractAbandonedOrderStatus,
  extractAbandonedPhone,
  extractAbandonedProductNames,
  isAbandonedRecovered,
  parseAbandonedMoneyAmount,
} from './cart-abandonment';

export type WooAbandonedRecoverResult = {
  recovered: boolean;
  matched: number;
  attributed?: boolean;
  skipped?: string;
};

async function loadTemplateButtons(
  db: SupabaseClient,
  accountId: string,
  templateName: string,
  language: string,
): Promise<TemplateButton[] | null> {
  const { data } = await db
    .from('message_templates')
    .select('buttons')
    .eq('account_id', accountId)
    .eq('name', templateName)
    .eq('language', language)
    .maybeSingle();
  let row = data;
  if (!row && language !== 'en_US') {
    const { data: fallback } = await db
      .from('message_templates')
      .select('buttons')
      .eq('account_id', accountId)
      .eq('name', templateName)
      .eq('language', 'en_US')
      .maybeSingle();
    row = fallback;
  }
  if (!row) {
    const { data: anyLang } = await db
      .from('message_templates')
      .select('buttons')
      .eq('account_id', accountId)
      .eq('name', templateName)
      .limit(1)
      .maybeSingle();
    row = anyLang;
  }
  const buttons = row?.buttons;
  return Array.isArray(buttons) ? (buttons as TemplateButton[]) : null;
}

export async function upsertWooAbandonedCartReminder(
  db: SupabaseClient,
  params: {
    accountId: string;
    storeUrl: string;
    payload: Record<string, unknown>;
    delayHours: number;
  },
): Promise<{
  skipped?: string;
  scheduled?: boolean;
  cancelled?: boolean;
  recovered?: boolean;
  matched?: number;
  attributed?: boolean;
}> {
  const { accountId, storeUrl, payload, delayHours } = params;
  const externalId = extractAbandonedExternalId(payload);
  if (!externalId) return { skipped: 'no_cart_id' };

  const orderStatus = extractAbandonedOrderStatus(payload);
  if (isAbandonedRecovered(orderStatus)) {
    const recovery = await markWooAbandonedCartRecovered(db, {
      accountId,
      storeUrl,
      payload,
      externalCartId: externalId,
    });
    return {
      cancelled: true,
      recovered: recovery.recovered,
      matched: recovery.matched,
      attributed: recovery.attributed,
      ...(recovery.skipped ? { skipped: recovery.skipped } : {}),
    };
  }

  // Only fire WhatsApp when the plugin marks the cart abandoned.
  if (orderStatus && orderStatus !== 'abandoned') {
    return { skipped: 'not_abandoned' };
  }

  const phone = extractAbandonedPhone(payload);
  const email = extractAbandonedEmail(payload);
  const name = extractAbandonedCustomerName(payload);
  const checkoutUrl = extractAbandonedCheckoutUrl(payload);
  const itemCount = extractAbandonedItemCount(payload);
  const productNames = extractAbandonedProductNames(payload);
  const cartTotal = extractAbandonedCartTotal(payload);
  const couponCode = extractAbandonedCouponCode(payload);

  if (!phone && !email) return { skipped: 'no_contact' };

  // Plugin already waited for cut-off; send as soon as abandoned hits (optional extra delay).
  const hours = Math.max(0, Math.min(168, delayHours));
  const remindAt = new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
  const now = new Date().toISOString();

  const { data: existing } = await db
    .from('woocommerce_abandoned_carts')
    .select('id, status')
    .eq('store_url', storeUrl)
    .eq('external_cart_id', externalId)
    .maybeSingle();

  if (existing?.status === 'sent') {
    return { skipped: 'already_sent' };
  }

  const row = {
    account_id: accountId,
    store_url: storeUrl,
    external_cart_id: externalId,
    phone,
    email,
    customer_name: name,
    checkout_url: checkoutUrl,
    item_count: itemCount > 0 ? itemCount : null,
    product_names: productNames,
    cart_total: cartTotal,
    coupon_code: couponCode,
    status: 'pending' as const,
    remind_at: remindAt,
    updated_at: now,
  };

  if (existing) {
    const { error } = await db
      .from('woocommerce_abandoned_carts')
      .update(row)
      .eq('id', existing.id);
    if (error) {
      console.error('[woocommerce] abandoned upsert update:', error);
      return { skipped: 'db' };
    }
  } else {
    const { error } = await db.from('woocommerce_abandoned_carts').insert({
      ...row,
      created_at: now,
    });
    if (error) {
      console.error('[woocommerce] abandoned upsert insert:', error);
      return { skipped: 'db' };
    }
  }

  return { scheduled: true };
}

export async function cancelWooAbandonedCart(
  db: SupabaseClient,
  params: {
    storeUrl: string;
    phone: string | null;
    email: string | null;
    externalCartId?: string | null;
  },
): Promise<void> {
  const now = new Date().toISOString();
  const { storeUrl, phone, email, externalCartId } = params;

  if (externalCartId) {
    await db
      .from('woocommerce_abandoned_carts')
      .update({ status: 'cancelled', updated_at: now })
      .eq('store_url', storeUrl)
      .eq('external_cart_id', externalCartId)
      .eq('status', 'pending');
  }

  if (phone) {
    await db
      .from('woocommerce_abandoned_carts')
      .update({ status: 'cancelled', updated_at: now })
      .eq('store_url', storeUrl)
      .eq('status', 'pending')
      .eq('phone', phone);
  }

  if (email) {
    await db
      .from('woocommerce_abandoned_carts')
      .update({ status: 'cancelled', updated_at: now })
      .eq('store_url', storeUrl)
      .eq('status', 'pending')
      .eq('email', email.toLowerCase());
  }
}

/**
 * Mark pending/sent abandoned carts as recovered when the plugin posts
 * order_status=completed (purchase via recovery checkout URL).
 */
export async function markWooAbandonedCartRecovered(
  db: SupabaseClient,
  params: {
    accountId: string;
    storeUrl: string;
    payload: Record<string, unknown>;
    externalCartId?: string | null;
  },
): Promise<WooAbandonedRecoverResult> {
  const { accountId, storeUrl, payload } = params;
  const externalCartId =
    params.externalCartId ?? extractAbandonedExternalId(payload);
  const phone = extractAbandonedPhone(payload);
  const email = extractAbandonedEmail(payload);
  const checkoutUrl = extractAbandonedCheckoutUrl(payload);
  const productNames = extractAbandonedProductNames(payload);
  const cartTotalRaw = extractAbandonedCartTotal(payload);
  const recoveredTotal = parseAbandonedMoneyAmount(cartTotalRaw);
  const now = new Date().toISOString();

  const recoverPatch = {
    status: 'recovered' as const,
    recovered_at: now,
    recovered_total: recoveredTotal > 0 ? recoveredTotal : null,
    recovered_product_names: productNames,
    ...(cartTotalRaw ? { cart_total: cartTotalRaw } : {}),
    ...(productNames ? { product_names: productNames } : {}),
    updated_at: now,
  };

  type CartRow = {
    id: string;
    status: string;
    phone: string | null;
    email: string | null;
    checkout_url: string | null;
    sent_at: string | null;
  };

  const matched = new Map<string, CartRow>();

  async function lookup(filters: {
    externalCartId?: string;
    phone?: string;
    email?: string;
  }): Promise<void> {
    let query = db
      .from('woocommerce_abandoned_carts')
      .select('id, status, phone, email, checkout_url, sent_at')
      .eq('account_id', accountId)
      .eq('store_url', storeUrl)
      .in('status', ['pending', 'sent', 'recovered']);
    if (filters.externalCartId) {
      query = query.eq('external_cart_id', filters.externalCartId);
    }
    if (filters.phone) query = query.eq('phone', filters.phone);
    if (filters.email) query = query.eq('email', filters.email);
    const { data, error } = await query;
    if (error) {
      console.error('[woocommerce] recover lookup:', error);
      return;
    }
    for (const row of data ?? []) {
      matched.set(row.id as string, row as CartRow);
    }
  }

  if (externalCartId) {
    await lookup({ externalCartId });
  }
  if (matched.size === 0 && phone) {
    await lookup({ phone });
  }
  if (matched.size === 0 && email) {
    await lookup({ email: email.toLowerCase() });
  }

  // Still cancel any leftover pending siblings so WhatsApp cannot send.
  await cancelWooAbandonedCart(db, {
    storeUrl,
    phone,
    email,
    externalCartId,
  });

  if (matched.size === 0) {
    // No prior abandoned row — insert a recovered stub so the report
    // still shows the completed webhook purchase.
    if (!externalCartId) {
      return { recovered: false, matched: 0, skipped: 'no_match' };
    }
    const { error: insErr } = await db.from('woocommerce_abandoned_carts').insert({
      account_id: accountId,
      store_url: storeUrl,
      external_cart_id: externalCartId,
      phone,
      email,
      customer_name: extractAbandonedCustomerName(payload),
      checkout_url: checkoutUrl,
      item_count: extractAbandonedItemCount(payload) || null,
      product_names: productNames,
      cart_total: cartTotalRaw,
      status: 'recovered',
      remind_at: now,
      recovered_at: now,
      recovered_total: recoveredTotal > 0 ? recoveredTotal : null,
      recovered_product_names: productNames,
      created_at: now,
      updated_at: now,
    });
    if (insErr) {
      console.error('[woocommerce] recover insert:', insErr);
      return { recovered: false, matched: 0, skipped: 'db' };
    }
  } else {
    const ids = [...matched.keys()];
    const { error: updErr } = await db
      .from('woocommerce_abandoned_carts')
      .update(recoverPatch)
      .in('id', ids);
    if (updErr) {
      console.error('[woocommerce] recover update:', updErr);
      return { recovered: false, matched: 0, skipped: 'db' };
    }
  }

  const rows = [...matched.values()];
  const hadSentReminder = rows.some(
    (r) => r.status === 'sent' || Boolean(r.sent_at),
  );
  const landing =
    checkoutUrl ||
    rows.map((r) => r.checkout_url).find((u) => typeof u === 'string' && u) ||
    null;
  let utm = parseUtmFromUrl(landing);
  if (!hasAnyUtm(utm) && (hadSentReminder || matched.size > 0)) {
    utm = {
      ...CAMPCO_WHATSAPP_UTM,
      utm_campaign: 'abandoned_cart',
      utm_content: 'recover',
    };
  }

  let attributed = false;
  if (hasAnyUtm(utm) && externalCartId) {
    const attr = await upsertAttributedOrder(db, {
      accountId,
      platform: 'woocommerce',
      storeKey: storeUrl,
      externalOrderId: `abandoned_recover:${externalCartId}`,
      orderNumber: null,
      currency: null,
      totalPrice: recoveredTotal,
      utm,
      landingSite: landing,
      customerPhone: phone,
      customerEmail: email,
      orderedAt: now,
    });
    attributed = attr.saved;
  }

  return {
    recovered: true,
    matched: matched.size || 1,
    attributed,
  };
}

export async function processDueWooAbandonedCarts(
  db: SupabaseClient,
  limit = 25,
  accountId?: string,
): Promise<{ processed: number; sent: number; skipped: number }> {
  const now = new Date().toISOString();
  let query = db
    .from('woocommerce_abandoned_carts')
    .select(
      'id, account_id, store_url, phone, customer_name, checkout_url, item_count, product_names, cart_total, coupon_code, status',
    )
    .eq('status', 'pending')
    .lte('remind_at', now)
    .order('remind_at', { ascending: true })
    .limit(limit);

  if (accountId) query = query.eq('account_id', accountId);

  const { data: due, error } = await query;
  if (error) {
    console.error('[woocommerce/cron] list due:', error);
    throw error;
  }
  if (!due?.length) return { processed: 0, sent: 0, skipped: 0 };

  let processed = 0;
  let sent = 0;
  let skipped = 0;

  for (const row of due) {
    const { data: claim } = await db
      .from('woocommerce_abandoned_carts')
      .update({ status: 'sent', sent_at: now, updated_at: now })
      .eq('id', row.id)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle();
    if (!claim) continue;
    processed++;

    const rowAccountId = row.account_id as string;
    const { data: connection } = await db
      .from('woocommerce_connections')
      .select('abandoned_template_name, abandoned_template_language')
      .eq('account_id', rowAccountId)
      .maybeSingle();

    const templateName = connection?.abandoned_template_name as
      | string
      | null
      | undefined;
    const phone = typeof row.phone === 'string' ? row.phone.trim() : '';
    const checkoutUrl =
      typeof row.checkout_url === 'string' ? row.checkout_url.trim() : '';

    if (!templateName || !phone || !checkoutUrl) {
      await db
        .from('woocommerce_abandoned_carts')
        .update({ status: 'skipped', updated_at: now })
        .eq('id', row.id);
      skipped++;
      continue;
    }

    const name =
      typeof row.customer_name === 'string' && row.customer_name.trim()
        ? row.customer_name.trim()
        : 'there';
    const firstName = name.split(/\s+/)[0] || 'there';
    const rawCount =
      typeof row.item_count === 'number' && row.item_count > 0
        ? Math.floor(row.item_count)
        : 0;
    const productNames =
      typeof row.product_names === 'string' && row.product_names.trim()
        ? row.product_names.trim()
        : '';
    // Prefer the plugin product list for {{2}}; fall back to a count.
    const itemsLabel =
      productNames || String(rawCount > 0 ? rawCount : 1);
    const cartTotal =
      typeof row.cart_total === 'string' && row.cart_total.trim()
        ? row.cart_total.trim()
        : '';

    try {
      const templateLanguage =
        (connection?.abandoned_template_language as string) || 'en';
      const checkoutWithUtm = campcoAbandonedCheckoutUrl(checkoutUrl);
      const buttons = await loadTemplateButtons(
        db,
        rowAccountId,
        templateName,
        templateLanguage,
      );
      const buttonDestination =
        (await resolveShippedButtonDestination(db, {
          accountId: rowAccountId,
          tracking: checkoutWithUtm,
          buttons,
          label: 'Abandoned cart',
          sourceKind: 'abandoned_cart',
        })) ?? checkoutWithUtm;
      if (buttonDestination === checkoutWithUtm) {
        try {
          await createTrackedOutboundLink(db, {
            accountId: rowAccountId,
            destinationUrl: checkoutWithUtm,
            label: 'Abandoned cart',
            sourceKind: 'abandoned_cart',
          });
        } catch (trackErr) {
          console.warn(
            '[woocommerce/abandoned] tracked link register failed:',
            trackErr,
          );
        }
      }
      const buttonParams = buttonParamsForDynamicUrls(
        buttons,
        buttonDestination,
      );

      const resolved = await resolveConversationByPhone(
        db,
        rowAccountId,
        phone,
        name,
      );
      // {{1}} name, {{2}} products, {{3}} cart total. Checkout = URL button only.
      const body = [firstName, itemsLabel, cartTotal || '—'];
      await sendMessageToConversation(db, rowAccountId, {
        conversationId: resolved.conversationId,
        messageType: 'template',
        templateName,
        templateLanguage,
        templateParams: body,
        templateMessageParams: {
          body,
          buttonParams,
        },
      });
      sent++;
    } catch (err) {
      if (err instanceof SendMessageError) {
        console.error(
          `[woocommerce/cron] send failed for ${row.id}: ${err.code} ${err.message}`,
        );
      } else {
        console.error(`[woocommerce/cron] send failed for ${row.id}:`, err);
      }
      await db
        .from('woocommerce_abandoned_carts')
        .update({ status: 'skipped', updated_at: now })
        .eq('id', row.id);
      skipped++;
    }
  }

  return { processed, sent, skipped };
}
