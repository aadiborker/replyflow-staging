import { SITE_URL } from '@/lib/site';

/** Public origin for Woo webhook delivery_url (no trailing slash). */
export function getWooAppUrl(): string {
  const url =
    process.env.WOOCOMMERCE_APP_URL?.trim() ||
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    SITE_URL;
  return url.replace(/\/$/, '');
}

/** Woo is always "configured" — keys are per-store, not env-global. */
export function isWooCommerceAvailable(): boolean {
  return Boolean(getWooAppUrl());
}
