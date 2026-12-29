/**
 * Extractors for WooCommerce REST order payloads (wc/v3).
 */

function metaValue(
  order: Record<string, unknown>,
  keys: string[],
): string | null {
  const meta = order.meta_data;
  if (!Array.isArray(meta)) return null;
  const want = new Set(keys.map((k) => k.toLowerCase()));
  for (const entry of meta) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    const key = typeof row.key === 'string' ? row.key.toLowerCase() : '';
    if (!want.has(key)) continue;
    if (typeof row.value === 'string' && row.value.trim()) {
      return row.value.trim();
    }
    if (typeof row.value === 'number') return String(row.value);
  }
  return null;
}

export function extractOrderPhone(order: Record<string, unknown>): string | null {
  const billing =
    order.billing && typeof order.billing === 'object'
      ? (order.billing as Record<string, unknown>)
      : null;
  const shipping =
    order.shipping && typeof order.shipping === 'object'
      ? (order.shipping as Record<string, unknown>)
      : null;

  const candidates = [
    billing?.phone,
    shipping?.phone,
    metaValue(order, ['_billing_phone', 'billing_phone', 'phone']),
  ];

  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c.trim();
  }
  return null;
}

export function extractOrderCustomerName(
  order: Record<string, unknown>,
): string | null {
  const billing =
    order.billing && typeof order.billing === 'object'
      ? (order.billing as Record<string, unknown>)
      : null;

  const first =
    typeof billing?.first_name === 'string' ? billing.first_name.trim() : '';
  const last =
    typeof billing?.last_name === 'string' ? billing.last_name.trim() : '';
  const combined = [first, last].filter(Boolean).join(' ');
  if (combined) return combined;

  if (typeof order.customer_id === 'number' && order.customer_id > 0) {
    // Name may only live on billing; fall through to email.
  }

  if (typeof billing?.email === 'string' && billing.email.trim()) {
    return billing.email.trim();
  }
  if (typeof order.billing_email === 'string' && order.billing_email.trim()) {
    return order.billing_email.trim();
  }

  return null;
}

export function extractOrderEmail(order: Record<string, unknown>): string | null {
  const billing =
    order.billing && typeof order.billing === 'object'
      ? (order.billing as Record<string, unknown>)
      : null;
  if (typeof billing?.email === 'string' && billing.email.trim()) {
    return billing.email.trim();
  }
  return null;
}

export function extractOrderNumber(order: Record<string, unknown>): string {
  if (typeof order.number === 'string' && order.number.trim()) {
    return `#${order.number.trim().replace(/^#/, '')}`;
  }
  if (order.number != null && typeof order.number !== 'object') {
    return `#${String(order.number)}`;
  }
  if (order.id != null) return String(order.id);
  return 'order';
}

/** Order number without leading # — matches Meta sample values like `10482`. */
export function extractOrderNumberPlain(order: Record<string, unknown>): string {
  return extractOrderNumber(order).replace(/^#/, '');
}

/**
 * Compact line-item summary for WhatsApp body vars, e.g.
 * `Ragi Flour x 2 | Jaggery Powder x 1`.
 *
 * Meta rejects newlines/tabs inside template parameters
 * ("Param text cannot have new-line/tab characters"), so items
 * must stay on one line — use ` | ` as a readable separator.
 */
export function extractOrderItemsSummary(order: Record<string, unknown>): string {
  const items = order.line_items;
  if (!Array.isArray(items) || items.length === 0) return 'your items';

  const parts: string[] = [];
  for (const entry of items) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    const name =
      typeof row.name === 'string' && row.name.trim()
        ? row.name.trim()
        : typeof row.product_id === 'number'
          ? `Item ${row.product_id}`
          : '';
    if (!name) continue;
    const qtyRaw = row.quantity;
    const qty =
      typeof qtyRaw === 'number' && Number.isFinite(qtyRaw)
        ? Math.max(1, Math.floor(qtyRaw))
        : typeof qtyRaw === 'string' && qtyRaw.trim() && Number.isFinite(Number(qtyRaw))
          ? Math.max(1, Math.floor(Number(qtyRaw)))
          : 1;
    parts.push(`${name} x ${qty}`);
  }

  if (parts.length === 0) return 'your items';

  // Meta body parameters cannot contain newlines; keep a readable one-line summary.
  const joined = parts.join(' | ');
  if (joined.length <= 500) return joined;
  return `${joined.slice(0, 497).trimEnd()}...`;
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
  AED: 'AED ',
};

/** Grand total for templates, e.g. `₹750.00`. */
export function extractOrderGrandTotal(order: Record<string, unknown>): string {
  const totalRaw =
    typeof order.total === 'string' && order.total.trim()
      ? order.total.trim()
      : order.total != null && typeof order.total !== 'object'
        ? String(order.total)
        : '';
  if (!totalRaw) return '—';

  const currency =
    typeof order.currency === 'string' ? order.currency.trim().toUpperCase() : '';
  const symbol = currency ? CURRENCY_SYMBOLS[currency] : undefined;
  if (symbol) return `${symbol}${totalRaw}`;
  if (currency) return `${currency} ${totalRaw}`;
  return totalRaw;
}

export function extractOrderStatus(order: Record<string, unknown>): string {
  if (typeof order.status !== 'string') return '';
  const status = order.status.trim().toLowerCase();
  // Some plugins/webhooks prefix statuses as wc-processing.
  return status.startsWith('wc-') ? status.slice(3) : status;
}

/**
 * Tracking from common shipment plugins (meta_data keys).
 * Prefers URL, then number.
 */
export function extractTracking(order: Record<string, unknown>): string {
  const url = metaValue(order, [
    '_tracking_url',
    'tracking_url',
    '_wc_shipment_tracking_items',
    'tracking_link',
    '_tracking_link',
  ]);
  // Shipment Tracking plugin stores JSON array in _wc_shipment_tracking_items
  if (url && url.startsWith('[')) {
    try {
      const parsed = JSON.parse(url) as Array<Record<string, unknown>>;
      const first = parsed[0];
      if (first) {
        if (typeof first.tracking_link === 'string' && first.tracking_link.trim()) {
          return first.tracking_link.trim();
        }
        if (
          typeof first.custom_tracking_link === 'string' &&
          first.custom_tracking_link.trim()
        ) {
          return first.custom_tracking_link.trim();
        }
        if (
          typeof first.tracking_number === 'string' &&
          first.tracking_number.trim()
        ) {
          return first.tracking_number.trim();
        }
      }
    } catch {
      // fall through
    }
  }
  if (url && /^https?:\/\//i.test(url)) return url;

  const number = metaValue(order, [
    '_tracking_number',
    'tracking_number',
    '_shipping_tracking_number',
  ]);
  if (number) return number;
  if (url) return url;
  return 'your tracking link';
}
