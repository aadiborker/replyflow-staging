/**
 * Reports — outbound message volume for a calendar date range.
 * Dates are interpreted as DD/MM/YYYY (inclusive, UTC day bounds).
 */

export type OutboundMessageCounts = {
  total: number;
  sending: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  /** delivered + read — “reached the handset” */
  delivered_or_read: number;
};

export type TemplateCategoryKey =
  | "Marketing"
  | "Utility"
  | "Authentication"
  | "Session"
  | "Unknown";

export type CategoryBucket = {
  total: number;
  delivered_or_read: number;
  failed: number;
};

export type CategoryBreakdown = Record<TemplateCategoryKey, CategoryBucket>;

export const CATEGORY_KEYS: TemplateCategoryKey[] = [
  "Marketing",
  "Utility",
  "Authentication",
  "Session",
  "Unknown",
];

export function emptyOutboundCounts(): OutboundMessageCounts {
  return {
    total: 0,
    sending: 0,
    sent: 0,
    delivered: 0,
    read: 0,
    failed: 0,
    delivered_or_read: 0,
  };
}

export function emptyCategoryBreakdown(): CategoryBreakdown {
  return {
    Marketing: { total: 0, delivered_or_read: 0, failed: 0 },
    Utility: { total: 0, delivered_or_read: 0, failed: 0 },
    Authentication: { total: 0, delivered_or_read: 0, failed: 0 },
    Session: { total: 0, delivered_or_read: 0, failed: 0 },
    Unknown: { total: 0, delivered_or_read: 0, failed: 0 },
  };
}

/** Map DB / Meta category strings onto our report keys. */
export function normalizeTemplateCategory(
  raw: string | null | undefined,
  hasTemplateName: boolean,
): TemplateCategoryKey {
  if (!hasTemplateName) return "Session";
  const c = (raw ?? "").trim().toLowerCase();
  if (c === "marketing") return "Marketing";
  if (c === "utility") return "Utility";
  if (c === "authentication" || c === "auth") return "Authentication";
  return "Unknown";
}

/** Parse strict DD/MM/YYYY → { y, m, d } or null. */
export function parseDdMmYyyy(
  input: string,
): { year: number; month: number; day: number } | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(input.trim());
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function formatDdMmYyyy(year: number, month: number, day: number): string {
  return `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}/${year}`;
}

/** Inclusive UTC day bounds for a DD/MM/YYYY range. */
export function rangeToIsoBounds(
  fromDdMmYyyy: string,
  toDdMmYyyy: string,
):
  | { ok: true; fromIso: string; toIso: string; from: string; to: string }
  | { ok: false; error: string } {
  const from = parseDdMmYyyy(fromDdMmYyyy);
  const to = parseDdMmYyyy(toDdMmYyyy);
  if (!from || !to) {
    return {
      ok: false,
      error: "Dates must be DD/MM/YYYY (example: 01/09/2026).",
    };
  }
  const fromUtc = Date.UTC(from.year, from.month - 1, from.day, 0, 0, 0, 0);
  const toUtc = Date.UTC(to.year, to.month - 1, to.day, 23, 59, 59, 999);
  if (toUtc < fromUtc) {
    return { ok: false, error: "End date must be on or after the start date." };
  }
  const maxMs = 366 * 24 * 60 * 60 * 1000;
  if (toUtc - fromUtc > maxMs) {
    return { ok: false, error: "Date range cannot exceed 366 days." };
  }
  return {
    ok: true,
    fromIso: new Date(fromUtc).toISOString(),
    toIso: new Date(toUtc).toISOString(),
    from: formatDdMmYyyy(from.year, from.month, from.day),
    to: formatDdMmYyyy(to.year, to.month, to.day),
  };
}

/**
 * Inclusive UTC bounds for a calendar month (1–12).
 * `from` / `to` are DD/MM/YYYY for the first and last day.
 */
export function monthToIsoBounds(
  year: number,
  month: number,
):
  | {
      ok: true;
      fromIso: string;
      toIso: string;
      from: string;
      to: string;
      year: number;
      month: number;
    }
  | { ok: false; error: string } {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    return { ok: false, error: "Year must be between 2000 and 2100." };
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    return { ok: false, error: "Month must be between 1 and 12." };
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const bounds = rangeToIsoBounds(
    formatDdMmYyyy(year, month, 1),
    formatDdMmYyyy(year, month, lastDay),
  );
  if (!bounds.ok) return bounds;
  return { ...bounds, year, month };
}

/**
 * Inclusive UTC bounds from the first day of `fromMonth` through the
 * last day of `toMonth`. Same 366-day cap as day ranges.
 */
export function monthRangeToIsoBounds(
  fromYear: number,
  fromMonth: number,
  toYear: number,
  toMonth: number,
):
  | {
      ok: true;
      fromIso: string;
      toIso: string;
      from: string;
      to: string;
    }
  | { ok: false; error: string } {
  const start = monthToIsoBounds(fromYear, fromMonth);
  if (!start.ok) return start;
  const end = monthToIsoBounds(toYear, toMonth);
  if (!end.ok) return end;
  return rangeToIsoBounds(start.from, end.to);
}

export function tallyOutboundStatuses(
  rows: Array<{ status: string | null }>,
): OutboundMessageCounts {
  const counts = emptyOutboundCounts();
  for (const row of rows) {
    counts.total += 1;
    const s = row.status ?? "";
    if (s === "sending") counts.sending += 1;
    else if (s === "sent") counts.sent += 1;
    else if (s === "delivered") counts.delivered += 1;
    else if (s === "read") counts.read += 1;
    else if (s === "failed") counts.failed += 1;
  }
  counts.delivered_or_read = counts.delivered + counts.read;
  return counts;
}

/** Same as tallyOutboundStatuses but for SQL GROUP BY rows with `cnt`. */
export function tallyOutboundStatusesFromAgg(
  rows: Array<{ status: string | null; cnt: number }>,
): OutboundMessageCounts {
  const counts = emptyOutboundCounts();
  for (const row of rows) {
    const n = Math.max(0, Number(row.cnt) || 0);
    if (n === 0) continue;
    counts.total += n;
    const s = row.status ?? "";
    if (s === "sending") counts.sending += n;
    else if (s === "sent") counts.sent += n;
    else if (s === "delivered") counts.delivered += n;
    else if (s === "read") counts.read += n;
    else if (s === "failed") counts.failed += n;
  }
  counts.delivered_or_read = counts.delivered + counts.read;
  return counts;
}

export function tallyByCategory(
  rows: Array<{
    status: string | null;
    template_name: string | null;
    category: string | null;
  }>,
): CategoryBreakdown {
  const breakdown = emptyCategoryBreakdown();
  for (const row of rows) {
    const key = normalizeTemplateCategory(
      row.category,
      Boolean(row.template_name?.trim()),
    );
    const bucket = breakdown[key];
    bucket.total += 1;
    const s = row.status ?? "";
    if (s === "delivered" || s === "read") bucket.delivered_or_read += 1;
    if (s === "failed") bucket.failed += 1;
  }
  return breakdown;
}

/** Category breakdown from SQL aggregates + template→category map. */
export function tallyByCategoryFromAgg(
  rows: Array<{
    status: string | null;
    template_name: string | null;
    cnt: number;
  }>,
  categoryByName: Map<string, string>,
): CategoryBreakdown {
  const breakdown = emptyCategoryBreakdown();
  for (const row of rows) {
    const n = Math.max(0, Number(row.cnt) || 0);
    if (n === 0) continue;
    const name = row.template_name?.trim() || null;
    const key = normalizeTemplateCategory(
      name ? (categoryByName.get(name) ?? null) : null,
      Boolean(name),
    );
    const bucket = breakdown[key];
    bucket.total += n;
    const s = row.status ?? "";
    if (s === "delivered" || s === "read") bucket.delivered_or_read += n;
    if (s === "failed") bucket.failed += n;
  }
  return breakdown;
}

/** Aggregate columns from a `broadcasts` row (trigger-maintained). */
export type BroadcastAggregateRow = {
  template_name: string | null;
  sent_count: number | null;
  delivered_count: number | null;
  read_count: number | null;
  failed_count: number | null;
};

/**
 * Fold broadcast campaign aggregates into volume tallies.
 * Broadcasts are not stored as `messages` rows, so Reports must merge them
 * the same way Template analytics does.
 *
 * Convention (matches webhook ladder): `sent_count` includes delivered/read;
 * `delivered_count` includes read; `failed_count` is separate.
 */
export function applyBroadcastAggregates(
  counts: OutboundMessageCounts,
  breakdown: CategoryBreakdown,
  broadcasts: BroadcastAggregateRow[],
  categoryByName: Map<string, string>,
): void {
  for (const bc of broadcasts) {
    const sent = Math.max(0, bc.sent_count ?? 0);
    const delivered = Math.max(0, bc.delivered_count ?? 0);
    const read = Math.max(0, bc.read_count ?? 0);
    const failed = Math.max(0, bc.failed_count ?? 0);

    // Clamp so noisy aggregates never go negative.
    const deliveredClamped = Math.min(delivered, sent || delivered);
    const readClamped = Math.min(read, deliveredClamped || read);
    const deliveredOnly = Math.max(0, deliveredClamped - readClamped);
    const sentOnly = Math.max(0, sent - deliveredClamped);

    counts.total += sent + failed;
    counts.sent += sentOnly;
    counts.delivered += deliveredOnly;
    counts.read += readClamped;
    counts.failed += failed;
    counts.delivered_or_read += deliveredClamped;

    const name = bc.template_name?.trim() || null;
    const key = normalizeTemplateCategory(
      name ? (categoryByName.get(name) ?? null) : null,
      Boolean(name),
    );
    const bucket = breakdown[key];
    bucket.total += sent + failed;
    bucket.delivered_or_read += deliveredClamped;
    bucket.failed += failed;
  }
}

/** Delivered (+ read) count for Marketing / Utility from broadcast aggregates. */
export function broadcastDeliveredByCategory(
  broadcasts: BroadcastAggregateRow[],
  categoryByName: Map<string, string>,
): { marketing: number; utility: number } {
  let marketing = 0;
  let utility = 0;
  for (const bc of broadcasts) {
    const delivered = Math.max(0, bc.delivered_count ?? 0);
    const name = bc.template_name?.trim() || null;
    const key = normalizeTemplateCategory(
      name ? (categoryByName.get(name) ?? null) : null,
      Boolean(name),
    );
    if (key === "Marketing") marketing += delivered;
    else if (key === "Utility") utility += delivered;
  }
  return { marketing, utility };
}
