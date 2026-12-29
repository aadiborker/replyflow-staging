/**
 * Helpers for private `chat-media` objects (migration 086).
 * Public bucket URLs stop working; signed URLs (or the sign API) replace them.
 */

export const CHAT_MEDIA_BUCKET = 'chat-media';

/** How long a freshly minted signed URL stays valid for Meta + UI. */
export const CHAT_MEDIA_SIGNED_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

/**
 * Extract the storage object path from a Supabase public or signed URL,
 * or return the input when it already looks like `account-<uuid>/...`.
 */
export function chatMediaObjectPath(urlOrPath: string): string | null {
  const trimmed = urlOrPath.trim();
  if (!trimmed) return null;

  if (/^account-[0-9a-f-]+\//i.test(trimmed)) {
    return trimmed.split('?')[0] ?? trimmed;
  }

  try {
    const u = new URL(trimmed);
    const markers = [
      `/object/public/${CHAT_MEDIA_BUCKET}/`,
      `/object/sign/${CHAT_MEDIA_BUCKET}/`,
      `/object/authenticated/${CHAT_MEDIA_BUCKET}/`,
    ];
    for (const marker of markers) {
      const idx = u.pathname.indexOf(marker);
      if (idx >= 0) {
        const path = decodeURIComponent(u.pathname.slice(idx + marker.length));
        return path.split('?')[0] || null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function isChatMediaStorageUrl(url: string): boolean {
  return chatMediaObjectPath(url) != null;
}
