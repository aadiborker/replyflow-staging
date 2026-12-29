/**
 * Payload helpers for Cart Abandonment Recovery for WooCommerce
 * (woo-cart-abandonment-recovery / CartFlows).
 *
 * Typical fields: first_name, email, phone_number, checkout_url,
 * product_names, cart_total, order_status (abandoned | completed).
 */

function asTrimmedString(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

function pickString(
  payload: Record<string, unknown>,
  keys: string[],
): string | null {
  for (const key of keys) {
    const direct = asTrimmedString(payload[key]);
    if (direct) return direct;
    const lower = asTrimmedString(payload[key.toLowerCase()]);
    if (lower) return lower;
  }
  return null;
}

export function extractAbandonedPhone(
  payload: Record<string, unknown>,
): string | null {
  return pickString(payload, [
    'phone_number',
    'phone',
    'Phone Number',
    'billing_phone',
    'wcf_phone',
  ]);
}

export function extractAbandonedEmail(
  payload: Record<string, unknown>,
): string | null {
  const email = pickString(payload, ['email', 'Email', 'billing_email']);
  return email ? email.toLowerCase() : null;
}

export function extractAbandonedCustomerName(
  payload: Record<string, unknown>,
): string | null {
  const first = pickString(payload, ['first_name', 'First Name', 'wcf_first_name']);
  const last = pickString(payload, ['last_name', 'Last Name', 'wcf_last_name']);
  const combined = [first, last].filter(Boolean).join(' ');
  if (combined) return combined;
  return pickString(payload, ['name', 'full_name', 'customer_name']);
}

export function extractAbandonedCheckoutUrl(
  payload: Record<string, unknown>,
): string | null {
  return pickString(payload, [
    'checkout_url',
    'checkout_link',
    'cart_url',
    'recovery_url',
    'Checkout URL',
  ]);
}

export function extractAbandonedOrderStatus(
  payload: Record<string, unknown>,
): string {
  const status = pickString(payload, [
    'order_status',
    'status',
    'cart_status',
    'wcf_order_status',
  ]);
  return status ? status.toLowerCase() : '';
}

export function extractAbandonedExternalId(
  payload: Record<string, unknown>,
): string | null {
  const direct = pickString(payload, [
    'session_id',
    'checkout_id',
    'cart_id',
    'id',
    'wcf_session_id',
  ]);
  if (direct) return direct;

  const email = extractAbandonedEmail(payload);
  const phone = extractAbandonedPhone(payload);
  const url = extractAbandonedCheckoutUrl(payload);
  if (email || phone || url) {
    return [email ?? '', phone ?? '', url ?? ''].join('|');
  }
  return null;
}

/** Raw product list from the plugin, e.g. `Product1, Product2 & Product3`. */
export function extractAbandonedProductNames(
  payload: Record<string, unknown>,
): string | null {
  const products = payload.products ?? payload.product_names ?? payload.Items;
  if (Array.isArray(products)) {
    const parts: string[] = [];
    for (const entry of products) {
      if (typeof entry === 'string' && entry.trim()) {
        parts.push(entry.trim());
        continue;
      }
      if (!entry || typeof entry !== 'object') continue;
      const row = entry as Record<string, unknown>;
      const name = asTrimmedString(row.name) ?? asTrimmedString(row.product_name);
      if (name) parts.push(name);
    }
    if (parts.length === 0) return null;
    const joined = parts.join(', ');
    return joined.length <= 500 ? joined : `${joined.slice(0, 497).trimEnd()}...`;
  }
  const names = asTrimmedString(products);
  if (!names) return null;
  return names.length <= 500 ? names : `${names.slice(0, 497).trimEnd()}...`;
}

/** Cart total as shown by the plugin, e.g. `₹20` or `750.00`. */
export function extractAbandonedCartTotal(
  payload: Record<string, unknown>,
): string | null {
  return pickString(payload, [
    'cart_total',
    'Cart Total',
    'order_total',
    'total',
  ]);
}

/** Numeric cart/order total for recovery revenue (strips currency symbols). */
export function parseAbandonedMoneyAmount(
  raw: string | number | null | undefined,
): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(0, raw);
  }
  if (typeof raw !== 'string' || !raw.trim()) return 0;
  const cleaned = raw.replace(/[^\d.,-]/g, '').replace(/,/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}

/** Optional recovery coupon from the plugin sample / Create Coupon. */
export function extractAbandonedCouponCode(
  payload: Record<string, unknown>,
): string | null {
  return pickString(payload, [
    'coupon_code',
    'Coupon Code',
    'coupon',
    'discount_code',
  ]);
}

/** Count items from product_names like "A, B & C" or a products array. */
export function extractAbandonedItemCount(
  payload: Record<string, unknown>,
): number {
  const products = payload.products ?? payload.product_names ?? payload.Items;
  if (Array.isArray(products)) {
    let total = 0;
    for (const entry of products) {
      if (!entry || typeof entry !== 'object') {
        total += 1;
        continue;
      }
      const row = entry as Record<string, unknown>;
      const qty = row.quantity ?? row.qty;
      if (typeof qty === 'number' && Number.isFinite(qty)) {
        total += Math.max(1, Math.floor(qty));
      } else {
        total += 1;
      }
    }
    return total;
  }

  const names = asTrimmedString(products);
  if (!names) return 0;
  // Plugin sample uses both commas and "&" between products.
  const parts = names
    .split(/,|&/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length;
}

export function isAbandonedRecovered(status: string): boolean {
  return (
    status === 'completed' ||
    status === 'recovered' ||
    status === 'complete' ||
    status === 'bought'
  );
}
