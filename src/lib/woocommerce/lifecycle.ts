import type { SupabaseClient } from '@supabase/supabase-js';

import {
  firstNameFrom,
  sendLifecycleTemplate,
  SendMessageError,
} from '@/lib/shopify/lifecycle';

export {
  firstNameFrom,
  sendLifecycleTemplate,
  SendMessageError,
};

export type WooConnectionRow = {
  account_id: string;
  store_url: string;
  order_template_name: string | null;
  order_template_language: string | null;
  shipped_template_name: string | null;
  delivered_template_name: string | null;
  cancelled_template_name: string | null;
};

/** Claim once per (store, topic, eventKey). Returns false if duplicate. */
export async function claimWooEvent(
  db: SupabaseClient,
  params: {
    accountId: string;
    storeUrl: string;
    topic: string;
    eventKey: string;
  },
): Promise<boolean> {
  const { error } = await db.from('woocommerce_order_events').insert({
    account_id: params.accountId,
    store_url: params.storeUrl,
    order_event_key: params.eventKey,
    topic: params.topic,
  });
  if (error) {
    if (error.code === '23505') return false;
    console.error('[woocommerce] claim event:', error);
    throw error;
  }
  return true;
}
