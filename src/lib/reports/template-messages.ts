import { normalizeTemplateCategory } from "@/lib/reports/message-volume";
import type { CategoryRate, PricingCategory } from "@/lib/whatsapp/pricing-estimate";

export type TemplateStatusInput = {
  templateName: string;
  status: string | null;
};

export type TemplateMetrics = {
  templateName: string;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  messages: number;
};

export type TemplateMessageRow = TemplateMetrics & {
  category: string | null;
  unitCost: number | null;
  estimatedCost: number | null;
};

export type TemplateMessageReport = {
  from: string;
  to: string;
  currency: string;
  usedRateCardFallback: boolean;
  rows: TemplateMessageRow[];
  totals: {
    sent: number;
    delivered: number;
    read: number;
    failed: number;
    messages: number;
    estimatedCost: number | null;
  };
};

export function emptyTemplateMetrics(templateName: string): TemplateMetrics {
  return {
    templateName,
    sent: 0,
    delivered: 0,
    read: 0,
    failed: 0,
    messages: 0,
  };
}

/** Same ladder as template analytics: failed is exclusive; delivered includes read. */
export function bumpTemplateStatus(
  bucket: TemplateMetrics,
  status: string | null,
  count = 1,
): void {
  const n = Math.max(0, count);
  if (n === 0) return;
  bucket.messages += n;
  const s = status ?? "";
  if (s === "failed") {
    bucket.failed += n;
    return;
  }
  bucket.sent += n;
  if (s === "delivered" || s === "read") bucket.delivered += n;
  if (s === "read") bucket.read += n;
}

export function aggregateTemplateStatuses(
  rows: TemplateStatusInput[],
): TemplateMetrics[] {
  const map = new Map<string, TemplateMetrics>();
  for (const row of rows) {
    const name = row.templateName.trim();
    if (!name) continue;
    let bucket = map.get(name);
    if (!bucket) {
      bucket = emptyTemplateMetrics(name);
      map.set(name, bucket);
    }
    bumpTemplateStatus(bucket, row.status);
  }
  return [...map.values()];
}

/** Fold SQL GROUP BY (template_name, status, cnt) into metrics. */
export function aggregateTemplateStatusCounts(
  rows: Array<{ templateName: string; status: string | null; cnt: number }>,
): TemplateMetrics[] {
  const map = new Map<string, TemplateMetrics>();
  for (const row of rows) {
    const name = row.templateName.trim();
    if (!name) continue;
    let bucket = map.get(name);
    if (!bucket) {
      bucket = emptyTemplateMetrics(name);
      map.set(name, bucket);
    }
    bumpTemplateStatus(bucket, row.status, Number(row.cnt) || 0);
  }
  return [...map.values()];
}

export function mergeTemplateMetrics(
  a: TemplateMetrics[],
  b: TemplateMetrics[],
): TemplateMetrics[] {
  const map = new Map<string, TemplateMetrics>();
  for (const row of [...a, ...b]) {
    const existing = map.get(row.templateName);
    if (!existing) {
      map.set(row.templateName, { ...row });
      continue;
    }
    existing.sent += row.sent;
    existing.delivered += row.delivered;
    existing.read += row.read;
    existing.failed += row.failed;
    existing.messages += row.messages;
  }
  return [...map.values()];
}

/**
 * Skip broadcast recipients whose Meta message id already appears in
 * `messages` so persisted inbox copies are not counted twice.
 */
export function mergeBroadcastRecipients(args: {
  existing: TemplateStatusInput[];
  countedMessageIds: Set<string>;
  recipients: Array<{
    templateName: string | null;
    status: string | null;
    whatsappMessageId: string | null;
  }>;
}): TemplateStatusInput[] {
  const out = [...args.existing];
  for (const rec of args.recipients) {
    const name = rec.templateName?.trim() ?? "";
    if (!name) continue;
    const wamid = rec.whatsappMessageId?.trim() ?? "";
    if (wamid && args.countedMessageIds.has(wamid)) continue;
    out.push({ templateName: name, status: rec.status });
  }
  return out;
}

export function roundMoney(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function applyTemplateCosts(
  metrics: TemplateMetrics[],
  categoryByName: Map<string, string>,
  rates: Record<PricingCategory, CategoryRate>,
): TemplateMessageRow[] {
  return metrics
    .map((row) => {
      const rawCategory = categoryByName.get(row.templateName) ?? null;
      const key = normalizeTemplateCategory(rawCategory, true);
      const rate =
        key === "Marketing"
          ? rates.MARKETING
          : key === "Utility"
            ? rates.UTILITY
            : null;
      const unitCost =
        rate?.unit_cost != null ? roundMoney(rate.unit_cost, 4) : null;
      const estimatedCost =
        unitCost != null ? roundMoney(unitCost * row.delivered, 2) : null;
      return {
        ...row,
        category: rawCategory,
        unitCost,
        estimatedCost,
      };
    })
    .sort((a, b) => {
      if (b.messages !== a.messages) return b.messages - a.messages;
      return a.templateName.localeCompare(b.templateName);
    });
}

export function buildTemplateMessageReport(args: {
  from: string;
  to: string;
  currency: string;
  usedRateCardFallback: boolean;
  rows: TemplateMessageRow[];
}): TemplateMessageReport {
  const totals = {
    sent: 0,
    delivered: 0,
    read: 0,
    failed: 0,
    messages: 0,
    estimatedCost: null as number | null,
  };
  let costSum = 0;
  let hasCost = false;
  for (const row of args.rows) {
    totals.sent += row.sent;
    totals.delivered += row.delivered;
    totals.read += row.read;
    totals.failed += row.failed;
    totals.messages += row.messages;
    if (row.estimatedCost != null) {
      costSum += row.estimatedCost;
      hasCost = true;
    }
  }
  totals.estimatedCost = hasCost ? roundMoney(costSum, 2) : null;
  return { ...args, totals };
}
