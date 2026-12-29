/** Parse multipart/form-data text bodies (e.g. WP Cart Abandonment Trigger Sample). */
export function parseMultipartFormData(
  rawBody: string,
  contentType: string,
): Record<string, unknown> {
  const boundaryMatch = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
  const boundary = (boundaryMatch?.[1] || boundaryMatch?.[2] || '').trim();
  if (!boundary) return {};

  const payload: Record<string, unknown> = {};
  const parts = rawBody.split(`--${boundary}`);
  for (const part of parts) {
    if (!part || part === '--' || part === '--\r\n' || part.trim() === '--') {
      continue;
    }
    const normalized = part.replace(/^\r?\n/, '').replace(/\r?\n$/, '');
    const sep = normalized.includes('\r\n\r\n')
      ? '\r\n\r\n'
      : normalized.includes('\n\n')
        ? '\n\n'
        : null;
    if (!sep) continue;
    const [rawHeaders, ...rest] = normalized.split(sep);
    let value = rest.join(sep);
    value = value.replace(/\r?\n(--)?$/, '').replace(/\r?\n$/, '');
    const nameMatch = /name="([^"]+)"/i.exec(rawHeaders || '');
    if (!nameMatch?.[1]) continue;
    if (/filename=/i.test(rawHeaders || '')) continue;
    payload[nameMatch[1]] = value;
  }
  return payload;
}
