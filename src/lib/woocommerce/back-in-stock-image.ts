/** The notifier plugin sends product_image as an HTML <img> tag. */
export function backInStockImageUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  const candidate = raw.startsWith('<')
    ? /\bsrc\s*=\s*(["'])(.*?)\1/i.exec(raw)?.[2]
    : raw;
  if (!candidate) return null;
  try {
    const url = new URL(candidate.replace(/&amp;/gi, '&'));
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}
