import crypto from 'crypto';

/**
 * Verify WooCommerce webhook signature.
 * Header: X-WC-Webhook-Signature = base64(HMAC-SHA256(rawBody, secret))
 * @see https://woocommerce.github.io/woocommerce-rest-api-docs/#webhooks
 */
export function verifyWooWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  webhookSecret: string,
): boolean {
  if (!signatureHeader || !webhookSecret) return false;

  const digest = crypto
    .createHmac('sha256', webhookSecret)
    .update(rawBody, 'utf8')
    .digest('base64');

  try {
    const a = Buffer.from(digest);
    const b = Buffer.from(signatureHeader);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/**
 * Token for Cart Abandonment plugin URLs that cannot send Woo HMAC
 * headers. Derived from the connection webhook secret so knowing the
 * UUID alone is not enough to schedule WhatsApp sends.
 */
export function abandonedWebhookToken(
  connectionId: string,
  webhookSecret: string,
): string {
  return crypto
    .createHmac('sha256', webhookSecret)
    .update(`abandoned:${connectionId}`)
    .digest('hex');
}

export function verifyAbandonedWebhookToken(
  connectionId: string,
  webhookSecret: string,
  provided: string | null | undefined,
): boolean {
  if (!provided || !webhookSecret) return false;
  const expected = abandonedWebhookToken(connectionId, webhookSecret);
  try {
    const a = Buffer.from(expected);
    const b = Buffer.from(provided);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
