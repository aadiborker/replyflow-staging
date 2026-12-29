import type { SupabaseClient } from '@supabase/supabase-js';

import { decrypt } from '@/lib/whatsapp/encryption';

import { firstNameFrom, sendLifecycleTemplate } from './lifecycle';
import {
  extractOrderCustomerName,
  extractOrderEmail,
  extractOrderGrandTotal,
  extractOrderItemsSummary,
  extractOrderNumber,
  extractOrderNumberPlain,
  extractOrderPhone,
  extractOrderStatus,
} from './order';
import { listWooOrders, type WooRestAuth } from './rest-api';
import { observeOrderStatus } from './status';

const POLL_INTERVAL_MS = 120_000;

type PollingConnection = {
  id: string;
  account_id: string;
  store_url: string;
  consumer_key: string;
  consumer_secret: string;
  polled_through: string | null;
  order_template_name: string | null;
  order_template_language: string;
  shipped_template_name: string | null;
  cancelled_template_name: string | null;
  delivered_template_name: string | null;
};

export async function pollWooCommerceOrders(db: SupabaseClient) {
  const now = Date.now();
  const through = new Date(Math.floor(now / 1000) * 1000).toISOString();
  const { data, error } = await db
    .from('woocommerce_connections')
    .select('id, account_id, store_url, consumer_key, consumer_secret, polled_through, order_template_name, order_template_language, shipped_template_name, cancelled_template_name, delivered_template_name')
    .eq('read_only_polling', true)
    .or(`polled_through.is.null,polled_through.lte.${new Date(now - POLL_INTERVAL_MS).toISOString()}`);

  if (error) throw error;
  const result = { stores: 0, orders: 0, sent: 0, failed: 0 };

  for (const connection of (data ?? []) as PollingConnection[]) {
    try {
      const auth: WooRestAuth = {
        storeUrl: connection.store_url,
        consumerKey: decrypt(connection.consumer_key),
        consumerSecret: decrypt(connection.consumer_secret),
      };
      const templates: Record<string, string | null> = {
        processing: connection.order_template_name,
        shipped: connection.shipped_template_name,
        cancelled: connection.cancelled_template_name,
        completed: connection.delivered_template_name,
      };
      // Overlap the previous boundary to allow for WooCommerce's second precision.
      const after = connection.polled_through
        ? new Date(Date.parse(connection.polled_through) - 1000).toISOString()
        : null;

      for await (const payload of listWooOrders(auth, { after, through })) {
        result.orders++;
        const transition = await observeOrderStatus({
          db,
          accountId: connection.account_id,
          storeUrl: connection.store_url,
          payload,
        }, true);

        const status = extractOrderStatus(payload);
        const templateName = status && Object.hasOwn(templates, status)
          ? templates[status]
          : null;
        const phone = extractOrderPhone(payload);
        if (!after || !transition || !templateName || !phone) continue;

        const name = extractOrderCustomerName(payload);
        const first = firstNameFrom(name, extractOrderEmail(payload));
        const templateParams =
          status === 'processing'
            ? [
                first,
                extractOrderNumberPlain(payload),
                extractOrderItemsSummary(payload),
                extractOrderGrandTotal(payload),
              ]
            : [first, extractOrderNumber(payload)];
        try {
          await sendLifecycleTemplate(db, {
            accountId: connection.account_id,
            templateName,
            templateLanguage: connection.order_template_language,
            phone,
            name,
            templateParams,
          });
          result.sent++;
        } catch (err) {
          result.failed++;
          console.error('[woocommerce/poll] template send failed', connection.id, payload.id, err);
        }
      }

      const { error: updateError } = await db
        .from('woocommerce_connections')
        .update({ polled_through: through })
        .eq('id', connection.id)
        .eq('read_only_polling', true)
        .or(`polled_through.is.null,polled_through.lt.${through}`);
      if (updateError) throw updateError;
      result.stores++;
    } catch (err) {
      result.failed++;
      console.error('[woocommerce/poll] store poll failed', connection.id, err);
    }
  }

  return result;
}
