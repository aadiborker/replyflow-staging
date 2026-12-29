/**
 * Short-lived in-memory cache for Inbox filter dropdown metadata
 * (tags / templates / companies). Avoids re-hitting the DB on every
 * conversation-list remount within the same session tab.
 */

type CacheEntry<T> = { value: T; expiresAt: number };

const TTL_MS = 60_000;
const store = new Map<string, CacheEntry<unknown>>();

export function getCachedFilterMeta<T>(key: string): T | null {
  const hit = store.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    store.delete(key);
    return null;
  }
  return hit.value as T;
}

export function setCachedFilterMeta<T>(key: string, value: T): void {
  store.set(key, { value, expiresAt: Date.now() + TTL_MS });
}
