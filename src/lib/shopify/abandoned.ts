import type { SupabaseClient } from '@supabase/supabase-js';

import type { TemplateButton } from '@/types';
import {
  extractCheckoutCustomerName,
  extractCheckoutEmail,
  extractCheckoutItemCount,
  extractCheckoutPhone,
  extractCheckoutUrl,
  isCheckoutCompleted,
} from './checkout';
import { resolveConversationByPhone } from '@/lib/whatsapp/resolve-conversation';
import {
  sendMessageToConversation,
  SendMessageError,
} from '@/lib/whatsapp/send-message';
import { resolveShippedButtonDestination } from '@/lib/shopify/lifecycle';
import { createTrackedOutboundLink } from '@/lib/tracking/tracked-links';
import { buttonParamsForDynamicUrls } from '@/lib/whatsapp/template-url-button';
import { campcoAbandonedCheckoutUrl } from '@/lib/tracking/utm';

async function loadTemplateButtons(
  db: SupabaseClient,
  accountId: string,
  templateName: string,
  language: string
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

export function productSummary(payload: Record<string, unknown>) {
  if (!Array.isArray(payload.line_items)) return null;
  return (
    payload.line_items
      .slice(0, 50)
      .map((item) =>
        item?.title ? String(item.title) + ' x ' + (item.quantity ?? 1) : ''
      )
      .filter(Boolean)
      .join(', ')
      .slice(0, 2000) || null
  );
}

export async function upsertAbandonedCheckoutReminder(
  db: SupabaseClient,
  params: {
    accountId: string;
    shopDomain: string;
    checkout: Record<string, unknown>;
    delayHours: number;
  }
): Promise<{ skipped?: string; scheduled?: boolean }> {
  const { accountId, shopDomain, checkout, delayHours } = params;
  const checkoutId =
    checkout.id != null
      ? String(checkout.id)
      : typeof checkout.token === 'string'
        ? checkout.token
        : null;
  if (!checkoutId) return { skipped: 'no_checkout_id' };

  if (isCheckoutCompleted(checkout)) {
    const { error } = await db
      .from('shopify_abandoned_checkouts')
      .update({
        status: 'cancelled',
        updated_at: new Date().toISOString(),
      })
      .eq('account_id', accountId)
      .eq('shop_domain', shopDomain)
      .eq('shopify_checkout_id', checkoutId)
      .in('status', ['pending', 'sending', 'skipped']);
    if (error) throw error;
    return { skipped: 'completed' };
  }

  const phone = extractCheckoutPhone(checkout);
  const email = extractCheckoutEmail(checkout);
  const name = extractCheckoutCustomerName(checkout);
  const checkoutUrl = extractCheckoutUrl(checkout);
  const itemCount = extractCheckoutItemCount(checkout);

  // Need a phone to send WhatsApp later; still store if we have email+url
  // so a later checkouts/update with phone can fill it in.
  if (!phone && !email) {
    return { skipped: 'no_contact' };
  }

  const hours = Math.max(0, Math.min(168, delayHours));
  const remindAt = new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
  const now = new Date().toISOString();

  const { data: existing, error: lookupError } = await db
    .from('shopify_abandoned_checkouts')
    .select('id, status')
    .eq('account_id', accountId)
    .eq('shop_domain', shopDomain)
    .eq('shopify_checkout_id', checkoutId)
    .maybeSingle();

  if (lookupError) throw lookupError;
  if (existing && !['pending', 'skipped'].includes(existing.status)) {
    return { skipped: 'inactive' };
  }

  const row = {
    account_id: accountId,
    shop_domain: shopDomain,
    shopify_checkout_id: checkoutId,
    checkout_token: checkout.token ?? null,
    products: productSummary(checkout),
    currency: checkout.currency ?? null,
    cart_total: checkout.total_price ?? null,
    sent_at: null,
    phone,
    email,
    customer_name: name,
    checkout_url: checkoutUrl,
    item_count: itemCount > 0 ? itemCount : null,
    status: 'pending' as const,
    remind_at: remindAt,
    updated_at: now,
  };

  if (existing) {
    const { error } = await db
      .from('shopify_abandoned_checkouts')
      .update(row)
      .eq('id', existing.id)
      .in('status', ['pending', 'skipped']);
    if (error) {
      console.error('[shopify] abandoned upsert update:', error);
      return { skipped: 'db' };
    }
  } else {
    const { error } = await db.from('shopify_abandoned_checkouts').insert({
      ...row,
      created_at: now,
    });
    if (error) {
      console.error('[shopify] abandoned upsert insert:', error);
      return { skipped: 'db' };
    }
  }

  return { scheduled: true };
}

export async function processDueAbandonedCheckouts(
  db: SupabaseClient,
  limit = 25,
  accountId?: string
): Promise<{ processed: number; sent: number; skipped: number }> {
  const now = new Date().toISOString();
  let query = db
    .from('shopify_abandoned_checkouts')
    .select(
      'id, account_id, shop_domain, phone, customer_name, checkout_url, item_count, status'
    )
    .eq('status', 'pending')
    .lte('remind_at', now)
    .order('remind_at', { ascending: true })
    .limit(limit);

  if (accountId) {
    query = query.eq('account_id', accountId);
  }

  const { data: due, error } = await query;

  if (error) {
    console.error('[shopify/cron] list due:', error);
    throw error;
  }
  if (!due?.length) return { processed: 0, sent: 0, skipped: 0 };

  let processed = 0;
  let sent = 0;
  let skipped = 0;

  for (const row of due) {
    const { data: claim, error: claimError } = await db
      .from('shopify_abandoned_checkouts')
      .update({ status: 'sending', updated_at: now })
      .eq('id', row.id)
      .eq('status', 'pending')
      .lte('remind_at', now)
      .select('*')
      .maybeSingle();
    if (claimError) throw claimError;
    if (!claim) continue;
    Object.assign(row, claim);
    processed++;

    const accountId = row.account_id as string;
    const { data: connection } = await db
      .from('shopify_connections')
      .select('abandoned_template_name, abandoned_template_language')
      .eq('account_id', accountId)
      .eq('shop_domain', row.shop_domain)
      .maybeSingle();

    const templateName = connection?.abandoned_template_name as
      string | null | undefined;
    const phone = typeof row.phone === 'string' ? row.phone.trim() : '';
    const checkoutUrl =
      typeof row.checkout_url === 'string' ? row.checkout_url.trim() : '';

    if (!templateName || !phone || !checkoutUrl) {
      await db
        .from('shopify_abandoned_checkouts')
        .update({ status: 'skipped', updated_at: now })
        .eq('id', row.id)
        .eq('status', 'sending')
        .throwOnError();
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
    // Meta body {{2}} — prefer a real count; fall back so older rows still send.
    const itemCountLabel = String(rawCount > 0 ? rawCount : 1);

    try {
      const templateLanguage =
        (connection?.abandoned_template_language as string) || 'en';
      // Always stamp abandoned_cart UTMs (any Shopify host / checkout.shopify.com).
      const checkoutWithUtm = campcoAbandonedCheckoutUrl(checkoutUrl);
      const buttons = await loadTemplateButtons(
        db,
        accountId,
        templateName,
        templateLanguage
      );
      // Prefer /l/ short link when the Meta button base is ReplyFlow.
      // Otherwise keep the UTM'd checkout on the store domain, and still
      // register a tracked row so Reports lists the abandoned_cart campaign.
      const buttonDestination =
        (await resolveShippedButtonDestination(db, {
          accountId,
          tracking: checkoutWithUtm,
          buttons,
          label: 'Abandoned cart',
          sourceKind: 'abandoned_cart',
        })) ?? checkoutWithUtm;
      if (buttonDestination === checkoutWithUtm) {
        try {
          await createTrackedOutboundLink(db, {
            accountId,
            destinationUrl: checkoutWithUtm,
            label: 'Abandoned cart',
            sourceKind: 'abandoned_cart',
          });
        } catch (trackErr) {
          console.warn(
            '[shopify/abandoned] tracked link register failed:',
            trackErr
          );
        }
      }
      const buttonParams = buttonParamsForDynamicUrls(
        buttons,
        buttonDestination
      );

      const resolved = await resolveConversationByPhone(
        db,
        accountId,
        phone,
        name
      );
      // Body: {{1}}=name, {{2}}=item count, optional {{3}}=checkout URL.
      const body = [firstName, itemCountLabel, checkoutWithUtm];
      const { data: active } = await db
        .from('shopify_abandoned_checkouts')
        .select('id')
        .eq('id', row.id)
        .eq('status', 'sending')
        .maybeSingle()
        .throwOnError();
      if (!active) continue;
      await sendMessageToConversation(db, accountId, {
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
    } catch (err) {
      if (err instanceof SendMessageError) {
        console.error(
          `[shopify/cron] send failed for ${row.id}: ${err.code} ${err.message}`
        );
      } else {
        console.error(`[shopify/cron] send failed for ${row.id}:`, err);
      }
      await db
        .from('shopify_abandoned_checkouts')
        .update({ status: 'skipped', updated_at: now })
        .eq('id', row.id)
        .eq('status', 'sending')
        .throwOnError();
      skipped++;
      continue;
    }
    const accepted = new Date().toISOString();
    await db
      .from('shopify_abandoned_checkouts')
      .update({ status: 'sent', sent_at: accepted, updated_at: accepted })
      .eq('id', row.id)
      .eq('status', 'sending')
      .throwOnError();
    sent++;
  }

  return { processed, sent, skipped };
}
