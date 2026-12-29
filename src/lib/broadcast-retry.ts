/**
 * Retry policy for Meta rate limits during broadcast fan-out.
 *
 * Narrow on purpose: retry ONLY on HTTP 429. Timeouts / 5xx are
 * `UnconfirmedTemplateSendError` (may already have reached Meta) and
 * must not be blindly replayed. Confirmed 4xx other than 429 fail the
 * recipient once.
 */

/** Attempts per recipient send, including the first. */
export const BATCH_SEND_ATTEMPTS = 4;

/** Fallback wait when a 429 arrives without a usable Retry-After. */
const DEFAULT_RETRY_MS = 5_000;

/** Never sleep longer than this on one retry, whatever the header says. */
const MAX_RETRY_MS = 120_000;

/**
 * How long to wait before replaying a send, or null if it must not be
 * replayed.
 *
 * @param status HTTP status of the failed attempt.
 * @param retryAfter Raw `Retry-After` header, if the response had one.
 */
export function batchRetryDelayMs(
  status: number,
  retryAfter: string | null,
): number | null {
  if (status !== 429) return null;

  const seconds = Number(retryAfter);
  if (!Number.isFinite(seconds) || seconds <= 0) return DEFAULT_RETRY_MS;
  return Math.min(seconds * 1_000, MAX_RETRY_MS);
}

/** Exponential backup when Meta omits Retry-After (attempt is 1-based). */
export function metaRateLimitBackoffMs(
  attempt: number,
  retryAfter: string | null,
): number {
  const fromHeader = batchRetryDelayMs(429, retryAfter);
  if (fromHeader != null && retryAfter && Number(retryAfter) > 0) {
    return fromHeader;
  }
  const exp = Math.min(DEFAULT_RETRY_MS * 2 ** Math.max(0, attempt - 1), MAX_RETRY_MS);
  return fromHeader == null ? exp : Math.max(fromHeader, exp);
}
