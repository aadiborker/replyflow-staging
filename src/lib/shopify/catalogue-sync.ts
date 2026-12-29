import type { SupabaseClient } from '@supabase/supabase-js';
import { decrypt } from '@/lib/whatsapp/encryption';
import { fetchShopifyCatalogue, type ShopifyCatalogueProduct } from './catalogue';
import { CAMPCO_SNAPSHOT_KEY, CAMPCO_SNAPSHOT_TABLE, fetchCampcoWebsiteCatalogue } from './campco-website-catalogue';
import { hasShopifyCatalogueAccess } from './config';

const DAY_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 15 * 60 * 1000;
const FETCH_TIMEOUT_MS = 3 * 60 * 1000;

export function latestCatalogueSyncSlot(now: Date): number {
  // 02:00 IST is 20:30 UTC on the preceding calendar date.
  const slot = new Date(now).setUTCHours(20, 30, 0, 0);
  return slot > now.getTime() ? slot - DAY_MS : slot;
}

export async function syncDueShopifyCatalogue(db: SupabaseClient, shopDomain: string) {
  const { data: connection, error: connectionError } = await db
    .from('shopify_connections')
    .select('id, access_token, scope, catalogue_refresh_revision')
    .eq('shop_domain', shopDomain)
    .maybeSingle();
  if (connectionError) throw connectionError;
  if (!connection) return { status: 'shop_not_connected' } as const;

  const key = { connection_id: connection.id, shop_domain: shopDomain };
  return syncCatalogueSnapshot(db, 'shopify_catalogues', key, (signal) => {
    if (!hasShopifyCatalogueAccess(connection.scope)) {
      throw new Error('Shopify connection needs catalogue access (read_products)');
    }
    return fetchShopifyCatalogue(shopDomain, decrypt(connection.access_token), signal);
  }, { revision: connection.catalogue_refresh_revision });
}

export async function requestShopifyCatalogueRefresh(db: SupabaseClient, shop: string) {
  const { error } = await db.rpc('request_shopify_catalogue_refresh', { target_shop: shop });
  if (error) throw error;
}

export function isShopifyCatalogueRefreshDue(
  now: Date,
  state: { next_attempt_at: string; last_error: string | null; refreshed_revision: number | null },
  revision: number,
): boolean {
  if (Date.parse(state.next_attempt_at) <= now.getTime()) return true;
  if (state.last_error) return false;
  return state.refreshed_revision === null || revision > state.refreshed_revision;
}

export function syncDueCampcoWebsiteCatalogue(db: SupabaseClient) {
  return syncCatalogueSnapshot(db, CAMPCO_SNAPSHOT_TABLE, CAMPCO_SNAPSHOT_KEY, fetchCampcoWebsiteCatalogue);
}

async function syncCatalogueSnapshot(
  db: SupabaseClient,
  table: string,
  key: Record<string, string>,
  load: (signal: AbortSignal) => Promise<ShopifyCatalogueProduct[]>,
  shopify?: { revision: number },
) {
  const slot = latestCatalogueSyncSlot(new Date());
  const { error: seedError } = await db
    .from(table)
    .upsert(
      { ...key, next_attempt_at: new Date(slot).toISOString() },
      { onConflict: Object.keys(key).join(','), ignoreDuplicates: true },
    );
  if (seedError) throw seedError;

  const now = new Date();
  const retryAt = new Date(now.getTime() + RETRY_MS).toISOString();
  let claimQuery = db
    .from(table)
    .update(shopify ? { refresh_lease_until: retryAt } : { next_attempt_at: retryAt })
    .match(key);
  if (shopify) {
    const { data: state, error } = await db.from(table)
      .select('next_attempt_at, last_error, refreshed_revision').match(key).single();
    if (error) throw error;
    if (!isShopifyCatalogueRefreshDue(now, state, shopify.revision)) return { status: 'not_due' } as const;
    claimQuery = claimQuery.eq('next_attempt_at', state.next_attempt_at)
      .or(`refresh_lease_until.is.null,refresh_lease_until.lte.${now.toISOString()}`);
  } else {
    claimQuery = claimQuery.lte('next_attempt_at', now.toISOString());
  }
  const { data: claim, error: claimError } = await claimQuery.select('next_attempt_at').maybeSingle();
  if (claimError) throw claimError;
  if (!claim) return { status: 'not_due' } as const;
  const lease = shopify ? { refresh_lease_until: retryAt } : { next_attempt_at: retryAt };

  try {
    const products = await load(AbortSignal.timeout(FETCH_TIMEOUT_MS));
    const finished = new Date();
    // Publish the complete snapshot in one write. A stale worker cannot
    // overwrite a newer import after its claim expires.
    const { data: published, error: publishError } = await db
      .from(table)
      .update({
        products,
        synced_at: finished.toISOString(),
        next_attempt_at: new Date((shopify ? finished.getTime() : latestCatalogueSyncSlot(finished)) + DAY_MS).toISOString(),
        last_error: null,
        ...(shopify ? { refresh_lease_until: null, refreshed_revision: shopify.revision } : {}),
      })
      .match({ ...key, ...lease })
      .select('next_attempt_at')
      .maybeSingle();
    if (publishError) throw publishError;
    return published
      ? { status: 'synced', products: products.length } as const
      : { status: 'claim_expired' } as const;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Catalogue sync failed';
    const { error: recordError } = await db
      .from(table)
      .update({
        last_error: message,
        ...(shopify ? { refresh_lease_until: null, next_attempt_at: retryAt } : {}),
      })
      .match({ ...key, ...lease });
    if (recordError) throw recordError;
    throw error;
  }
}
