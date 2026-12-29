export type DateRangeUnit = "day" | "week" | "month" | "year";

export type IsoDateRange = { from: string; to: string };

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function toIsoDateLocal(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/**
 * Inclusive local range ending today.
 * 1 day = today only.
 * 1 week = today and the previous 6 days.
 * 1 month / 1 year = same calendar day that many units ago.
 */
export function lastNRange(
  amount: number,
  unit: DateRangeUnit,
  now: Date = new Date(),
): IsoDateRange {
  const n = Number.isFinite(amount) ? Math.max(1, Math.min(99, Math.floor(amount))) : 1;
  const end = startOfLocalDay(now);
  const start = startOfLocalDay(now);
  if (unit === "day") {
    start.setDate(start.getDate() - (n - 1));
  } else if (unit === "week") {
    start.setDate(start.getDate() - (n * 7 - 1));
  } else if (unit === "month") {
    start.setMonth(start.getMonth() - n);
  } else {
    start.setFullYear(start.getFullYear() - n);
  }
  return { from: toIsoDateLocal(start), to: toIsoDateLocal(end) };
}

export function formatIsoDateLabel(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return iso;
  const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  try {
    return new Intl.DateTimeFormat(undefined, {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(date);
  } catch {
    return iso;
  }
}

export function formatIsoRangeLabel(from: string, to: string): string {
  return `${formatIsoDateLabel(from)} → ${formatIsoDateLabel(to)}`;
}

