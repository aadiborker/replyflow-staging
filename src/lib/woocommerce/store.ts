/**
 * Normalize a merchant-entered WooCommerce store URL to
 * `https://host` (no path, no trailing slash). Returns null if invalid.
 */
export function normalizeStoreUrl(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;

  let withScheme = raw;
  if (!/^https?:\/\//i.test(withScheme)) {
    withScheme = `https://${withScheme}`;
  }

  try {
    const url = new URL(withScheme);
    if (!url.hostname) return null;
    // Allow localhost for local Woo testing; otherwise require a dotted host.
    if (url.hostname !== 'localhost' && !url.hostname.includes('.')) {
      return null;
    }
    const protocol = url.protocol === 'http:' ? 'http:' : 'https:';
    return `${protocol}//${url.host}`.replace(/\/$/, '');
  } catch {
    return null;
  }
}

/** Compare two store URLs after normalization. */
export function storeUrlsMatch(a: string, b: string): boolean {
  const na = normalizeStoreUrl(a);
  const nb = normalizeStoreUrl(b);
  if (!na || !nb) return false;
  return na.toLowerCase() === nb.toLowerCase();
}
