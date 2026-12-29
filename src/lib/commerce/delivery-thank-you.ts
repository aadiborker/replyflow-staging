import type { SupabaseClient } from '@supabase/supabase-js';
import { sendLifecycleTemplate } from '@/lib/shopify/lifecycle';

type Platform = 'shopify' | 'woocommerce';

export async function recordDeliveryFollowup(db: SupabaseClient, input: {
  accountId: string;
  platform: Platform;
  orderId: string;
  deliveryMessageId: string;
  phone: string;
  customerName: string | null;
  templateName: string;
  templateLanguage: string;
  delayHours: number;
}) {
  const { error } = await db.from('delivery_thank_you_followups').upsert({
    account_id: input.accountId,
    platform: input.platform,
    order_id: input.orderId,
    delivery_message_id: input.deliveryMessageId,
    phone: input.phone,
    customer_name: input.customerName,
    template_name: input.templateName,
    template_language: input.templateLanguage,
    delay_hours: input.delayHours,
  }, { onConflict: 'account_id,platform,order_id', ignoreDuplicates: true });
  if (error) throw error;
  // A fast Meta receipt can arrive before this row is inserted.
  const { data: message } = await db.from('messages')
    .select('status, conversations!inner(account_id)')
    .eq('message_id', input.deliveryMessageId)
    .eq('conversations.account_id', input.accountId)
    .maybeSingle();
  if (message?.status === 'delivered' || message?.status === 'read') {
    await scheduleDeliveredFollowup(db, input.accountId, input.deliveryMessageId, new Date().toISOString());
  }
}

export async function scheduleDeliveredFollowup(db: SupabaseClient, accountId: string, messageId: string, deliveredAt: string) {
  const { data: row, error } = await db.from('delivery_thank_you_followups')
    .select('id,delay_hours')
    .eq('account_id', accountId)
    .eq('delivery_message_id', messageId)
    .eq('status', 'awaiting_delivery')
    .maybeSingle();
  if (error) throw error;
  if (!row) return;
  const runAt = new Date(new Date(deliveredAt).getTime() + Number(row.delay_hours) * 3600000).toISOString();
  const { error: updateError } = await db.from('delivery_thank_you_followups')
    .update({ status: 'pending', delivered_at: deliveredAt, run_at: runAt })
    .eq('id', row.id).eq('status', 'awaiting_delivery');
  if (updateError) throw updateError;
}

export async function processDueDeliveryFollowups(db: SupabaseClient, limit = 25) {
  const { data: due, error } = await db.from('delivery_thank_you_followups')
    .select('*').eq('status', 'pending').lte('run_at', new Date().toISOString())
    .order('run_at', { ascending: true }).limit(limit);
  if (error) throw error;
  let sent = 0;
  let skipped = 0;
  for (const row of due ?? []) {
    const { data: claim, error: claimError } = await db.from('delivery_thank_you_followups')
      .update({ status: 'sending' }).eq('id', row.id).eq('status', 'pending')
      .select('id').maybeSingle();
    if (claimError) throw claimError;
    if (!claim) continue;
    try {
      const table = row.platform === 'shopify' ? 'shopify_connections' : 'woocommerce_connections';
      const { data: connection, error: connectionError } = await db.from(table)
        .select('thank_you_enabled').eq('account_id', row.account_id).maybeSingle();
      if (connectionError) throw connectionError;
      if (!connection?.thank_you_enabled) {
        await db.from('delivery_thank_you_followups').update({ status: 'cancelled' }).eq('id', row.id);
        skipped++;
        continue;
      }
      await sendLifecycleTemplate(db, {
        accountId: row.account_id,
        templateName: row.template_name,
        templateLanguage: row.template_language,
        phone: row.phone,
        name: row.customer_name,
        templateParams: [],
      });
      const { error: doneError } = await db.from('delivery_thank_you_followups')
        .update({ status: 'sent', sent_at: new Date().toISOString() }).eq('id', row.id);
      if (doneError) throw doneError;
      sent++;
    } catch (err) {
      console.error('[delivery-thank-you] send failed', row.id, err);
      await db.from('delivery_thank_you_followups').update({
        status: 'failed',
        error_message: err instanceof Error ? err.message.slice(0, 500) : String(err).slice(0, 500),
      }).eq('id', row.id);
    }
  }
  return { processed: due?.length ?? 0, sent, skipped };
}
