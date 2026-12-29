/**
 * Meta WhatsApp per-message cost estimates for Reports.
 *
 * Uses WABA pricing_analytics (COST + VOLUME) to derive unit rates for
 * MARKETING / UTILITY, then multiplies by local delivered counts.
 */

const META_API_VERSION = "v21.0";
const META_API_BASE = `https://graph.facebook.com/${META_API_VERSION}`;

export type PricingEstimateErrorCode =
  | "whatsapp_not_configured"
  | "token_decrypt_failed"
  | "meta_permission"
  | "meta_upstream"
  | "no_pricing_data";

export class PricingEstimateError extends Error {
  readonly code: PricingEstimateErrorCode;
  constructor(code: PricingEstimateErrorCode, message: string) {
    super(message);
    this.name = "PricingEstimateError";
    this.code = code;
  }
}

export type PricingCategory = "MARKETING" | "UTILITY";

export interface PricingDataPoint {
  pricing_category?: string;
  pricing_type?: string;
  volume?: number;
  cost?: number;
  country?: string;
}

export interface CategoryRate {
  /** Approximate cost of one delivered message in this category. */
  unit_cost: number | null;
  /** Sum of Meta COST in the lookback window. */
  meta_cost: number;
  /** Sum of Meta VOLUME in the lookback window. */
  meta_volume: number;
}

export interface CategoryEstimate extends CategoryRate {
  /** Local delivered (+ read) message count in the report range. */
  message_count: number;
  /** unit_cost × message_count when unit_cost is known. */
  estimated_cost: number | null;
}

export interface MessageCostEstimate {
  currency: string;
  from: string;
  to: string;
  marketing: CategoryEstimate;
  utility: CategoryEstimate;
  /** Sum of estimated_cost for categories that have a rate. */
  estimated_total: number | null;
  fetched_at: string;
  source: string;
  /** True when Meta blocked COST (partner/BSP billing) and we used a rate card. */
  used_rate_card_fallback: boolean;
}

/** Meta India list rates (recipient +91), effective ~Jan 2026. BSP markups not included. */
export const INDIA_LIST_RATES_INR = {
  MARKETING: 0.8631,
  UTILITY: 0.1150,
} as const;

export function isPartnerBillingBlockedMessage(message: string): boolean {
  return /partner|BSP|Solution Partner|credit line|billed through|ಪಾಲುದಾರ/i.test(
    message,
  );
}

export function indiaRateCardRates(): Record<PricingCategory, CategoryRate> {
  return {
    MARKETING: {
      unit_cost: INDIA_LIST_RATES_INR.MARKETING,
      meta_cost: 0,
      meta_volume: 0,
    },
    UTILITY: {
      unit_cost: INDIA_LIST_RATES_INR.UTILITY,
      meta_cost: 0,
      meta_volume: 0,
    },
  };
}

export function emptyCategoryRate(): CategoryRate {
  return { unit_cost: null, meta_cost: 0, meta_volume: 0 };
}

/**
 * Aggregate REGULAR MARKETING / UTILITY data points into unit rates.
 * Free / service rows are ignored for paid unit-cost derivation.
 */
export function aggregateCategoryRates(
  points: PricingDataPoint[],
): Record<PricingCategory, CategoryRate> {
  const out: Record<PricingCategory, CategoryRate> = {
    MARKETING: emptyCategoryRate(),
    UTILITY: emptyCategoryRate(),
  };

  for (const p of points) {
    const cat = (p.pricing_category ?? "").toUpperCase();
    if (cat !== "MARKETING" && cat !== "UTILITY") continue;
    const pricingType = (p.pricing_type ?? "REGULAR").toUpperCase();
    // Only billable regular deliveries contribute to a paid unit rate.
    if (pricingType !== "REGULAR") continue;

    const volume = Number(p.volume ?? 0);
    const cost = Number(p.cost ?? 0);
    if (!Number.isFinite(volume) || !Number.isFinite(cost)) continue;

    out[cat].meta_volume += volume;
    out[cat].meta_cost += cost;
  }

  for (const key of ["MARKETING", "UTILITY"] as const) {
    const row = out[key];
    if (row.meta_volume > 0) {
      row.unit_cost = row.meta_cost / row.meta_volume;
    }
  }

  return out;
}

export function buildCategoryEstimate(
  rate: CategoryRate,
  messageCount: number,
): CategoryEstimate {
  const count = Math.max(0, Math.floor(messageCount));
  const estimated_cost =
    rate.unit_cost != null ? rate.unit_cost * count : null;
  return {
    ...rate,
    message_count: count,
    estimated_cost,
  };
}

export function sumEstimatedTotal(
  marketing: CategoryEstimate,
  utility: CategoryEstimate,
): number | null {
  const parts = [marketing.estimated_cost, utility.estimated_cost].filter(
    (n): n is number => n != null && Number.isFinite(n),
  );
  if (!parts.length) return null;
  return parts.reduce((a, b) => a + b, 0);
}

interface MetaErrorBody {
  error?: {
    message?: string;
    code?: number;
    type?: string;
    error_user_msg?: string;
    error_data?: { details?: string };
    error_subcode?: number;
  };
}

async function readMetaJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function throwFromMetaResponse(response: Response, body: unknown): never {
  const err = (body as MetaErrorBody | null)?.error;
  const parts = [
    err?.message,
    err?.error_user_msg,
    err?.error_data?.details,
  ].filter((p): p is string => Boolean(p && p.trim()));
  const message =
    parts.length > 0
      ? parts.join(" — ")
      : `Meta request failed with HTTP ${response.status}`;
  const permission =
    response.status === 401 ||
    response.status === 403 ||
    /permission|oauth|business_management|#10|#200/i.test(message);
  throw new PricingEstimateError(
    permission ? "meta_permission" : "meta_upstream",
    message,
  );
}

export async function fetchWabaCurrency(args: {
  accessToken: string;
  wabaId: string;
}): Promise<string> {
  const url =
    `${META_API_BASE}/${encodeURIComponent(args.wabaId)}?fields=currency`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${args.accessToken}` },
    cache: "no-store",
  });
  const body = await readMetaJson(res);
  if (!res.ok) {
    // Soft-fail — caller can still assume INR for India businesses.
    return "INR";
  }
  return (
    ((body as { currency?: string })?.currency || "INR").toUpperCase()
  );
}

/**
 * Prefer live Meta COST/VOLUME rates; if Meta blocks partner/BSP billing
 * cost analytics, fall back to published India list rates.
 */
export async function resolveCategoryRates(args: {
  accessToken: string;
  wabaId: string;
  startSec: number;
  endSec: number;
}): Promise<{
  rates: Record<PricingCategory, CategoryRate>;
  currency: string;
  source: string;
  used_rate_card_fallback: boolean;
}> {
  try {
    const live = await fetchCategoryRates(args);
    const hasRate =
      live.rates.MARKETING.unit_cost != null ||
      live.rates.UTILITY.unit_cost != null;
    if (hasRate) {
      return {
        ...live,
        source: "pricing_analytics.unit_cost_x_local_count",
        used_rate_card_fallback: false,
      };
    }
    // Meta answered but no paid rows — still try rate card so counts show a number.
    const currency =
      live.currency ||
      (await fetchWabaCurrency({
        accessToken: args.accessToken,
        wabaId: args.wabaId,
      }));
    if (currency === "INR") {
      return {
        rates: indiaRateCardRates(),
        currency: "INR",
        source: "meta_india_list_rate_card",
        used_rate_card_fallback: true,
      };
    }
    return {
      ...live,
      source: "pricing_analytics.unit_cost_x_local_count",
      used_rate_card_fallback: false,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!isPartnerBillingBlockedMessage(message)) throw err;

    console.warn(
      "[pricing-estimate] Meta cost blocked (partner/BSP); using India list rate card:",
      message,
    );
    const currency = await fetchWabaCurrency({
      accessToken: args.accessToken,
      wabaId: args.wabaId,
    });
    // India list card is the common case for Kannada/BSP errors in this product.
    return {
      rates: indiaRateCardRates(),
      currency: currency === "USD" ? "INR" : currency,
      source: "meta_india_list_rate_card",
      used_rate_card_fallback: true,
    };
  }
}

function extractDataPoints(body: unknown): PricingDataPoint[] {
  // fields=pricing_analytics… shape
  const nested = (
    body as {
      pricing_analytics?: { data?: Array<{ data_points?: PricingDataPoint[] }> };
    }
  )?.pricing_analytics?.data;
  if (Array.isArray(nested)) {
    return nested.flatMap((block) => block.data_points ?? []);
  }
  // edge /pricing_analytics shape
  const edge = (body as { data?: Array<{ data_points?: PricingDataPoint[] }> })
    ?.data;
  if (Array.isArray(edge)) {
    return edge.flatMap((block) => block.data_points ?? []);
  }
  return [];
}

/**
 * Fetch Meta pricing analytics and derive MARKETING / UTILITY unit rates
 * for [startSec, endSec] (unix seconds).
 */
export async function fetchCategoryRates(args: {
  accessToken: string;
  wabaId: string;
  startSec: number;
  endSec: number;
}): Promise<{ rates: Record<PricingCategory, CategoryRate>; currency: string }> {
  const { accessToken, wabaId, startSec, endSec } = args;

  // Meta field filters take comma-separated lists in parentheses — not JSON arrays.
  // Official form: .metric_types(COST,VOLUME).dimensions(PRICING_CATEGORY,…)
  const fields =
    `currency,pricing_analytics.start(${startSec}).end(${endSec})` +
    `.granularity(DAILY)` +
    `.metric_types(COST,VOLUME)` +
    `.pricing_categories(MARKETING,UTILITY)` +
    `.pricing_types(REGULAR)` +
    `.dimensions(PRICING_CATEGORY)`;

  // Keep parentheses/commas readable for Graph field expansion (same as Meta curl -g examples).
  const url =
    `${META_API_BASE}/${encodeURIComponent(wabaId)}` +
    `?fields=${fields}`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  const body = await readMetaJson(res);
  if (!res.ok) throwFromMetaResponse(res, body);

  const currency =
    ((body as { currency?: string })?.currency || "USD").toUpperCase();
  const points = extractDataPoints(body);
  const rates = aggregateCategoryRates(points);

  if (
    rates.MARKETING.meta_volume <= 0 &&
    rates.UTILITY.meta_volume <= 0 &&
    rates.MARKETING.meta_cost <= 0 &&
    rates.UTILITY.meta_cost <= 0
  ) {
    // Still return empty rates — caller can show “no Meta pricing in range”.
    return { rates, currency };
  }

  return { rates, currency };
}

export function assembleMessageCostEstimate(args: {
  currency: string;
  from: string;
  to: string;
  rates: Record<PricingCategory, CategoryRate>;
  marketingCount: number;
  utilityCount: number;
  source?: string;
  used_rate_card_fallback?: boolean;
}): MessageCostEstimate {
  const marketing = buildCategoryEstimate(
    args.rates.MARKETING,
    args.marketingCount,
  );
  const utility = buildCategoryEstimate(args.rates.UTILITY, args.utilityCount);
  return {
    currency: args.currency,
    from: args.from,
    to: args.to,
    marketing,
    utility,
    estimated_total: sumEstimatedTotal(marketing, utility),
    fetched_at: new Date().toISOString(),
    source: args.source ?? "pricing_analytics.unit_cost_x_local_count",
    used_rate_card_fallback: Boolean(args.used_rate_card_fallback),
  };
}
