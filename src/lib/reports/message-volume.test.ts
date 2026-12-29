import { describe, expect, it } from "vitest";
import {
  applyBroadcastAggregates,
  emptyCategoryBreakdown,
  emptyOutboundCounts,
  monthRangeToIsoBounds,
  monthToIsoBounds,
  normalizeTemplateCategory,
  parseDdMmYyyy,
  rangeToIsoBounds,
  tallyByCategory,
  tallyOutboundStatuses,
} from "./message-volume";

describe("parseDdMmYyyy", () => {
  it("parses valid dates", () => {
    expect(parseDdMmYyyy("01/09/2026")).toEqual({
      year: 2026,
      month: 9,
      day: 1,
    });
  });

  it("rejects invalid calendar dates", () => {
    expect(parseDdMmYyyy("31/02/2026")).toBeNull();
    expect(parseDdMmYyyy("2026-09-01")).toBeNull();
  });
});

describe("monthToIsoBounds", () => {
  it("covers the full calendar month in UTC", () => {
    const r = monthToIsoBounds(2026, 9);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.from).toBe("01/09/2026");
    expect(r.to).toBe("30/09/2026");
    expect(r.fromIso).toBe("2026-09-01T00:00:00.000Z");
    expect(r.toIso).toBe("2026-09-30T23:59:59.999Z");
  });

  it("handles February in a leap year", () => {
    const r = monthToIsoBounds(2024, 2);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.to).toBe("29/02/2024");
  });
});

describe("monthRangeToIsoBounds", () => {
  it("spans the first day of the start month through the last day of the end month", () => {
    const r = monthRangeToIsoBounds(2026, 8, 2026, 10);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.from).toBe("01/08/2026");
    expect(r.to).toBe("31/10/2026");
    expect(r.fromIso).toBe("2026-08-01T00:00:00.000Z");
    expect(r.toIso).toBe("2026-10-31T23:59:59.999Z");
  });

  it("treats a single month as that full calendar month", () => {
    const r = monthRangeToIsoBounds(2026, 9, 2026, 9);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.from).toBe("01/09/2026");
    expect(r.to).toBe("30/09/2026");
  });

  it("rejects an inverted month range", () => {
    expect(monthRangeToIsoBounds(2026, 10, 2026, 8).ok).toBe(false);
  });
});

describe("rangeToIsoBounds", () => {
  it("builds inclusive UTC bounds", () => {
    const r = rangeToIsoBounds("01/09/2026", "03/09/2026");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.fromIso).toBe("2026-09-01T00:00:00.000Z");
    expect(r.toIso).toBe("2026-09-03T23:59:59.999Z");
  });

  it("rejects inverted range", () => {
    const r = rangeToIsoBounds("03/09/2026", "01/09/2026");
    expect(r.ok).toBe(false);
  });
});

describe("tallyOutboundStatuses", () => {
  it("counts statuses and delivered_or_read", () => {
    const t = tallyOutboundStatuses([
      { status: "sent" },
      { status: "delivered" },
      { status: "read" },
      { status: "failed" },
    ]);
    expect(t.total).toBe(4);
    expect(t.sent).toBe(1);
    expect(t.delivered).toBe(1);
    expect(t.read).toBe(1);
    expect(t.failed).toBe(1);
    expect(t.delivered_or_read).toBe(2);
  });
});

describe("normalizeTemplateCategory", () => {
  it("maps Meta categories and session messages", () => {
    expect(normalizeTemplateCategory("MARKETING", true)).toBe("Marketing");
    expect(normalizeTemplateCategory("Utility", true)).toBe("Utility");
    expect(normalizeTemplateCategory(null, false)).toBe("Session");
    expect(normalizeTemplateCategory(null, true)).toBe("Unknown");
  });
});

describe("tallyByCategory", () => {
  it("splits marketing vs utility vs session", () => {
    const b = tallyByCategory([
      { status: "delivered", template_name: "promo", category: "Marketing" },
      { status: "read", template_name: "order_update", category: "Utility" },
      { status: "sent", template_name: null, category: null },
      { status: "failed", template_name: "promo", category: "Marketing" },
    ]);
    expect(b.Marketing.total).toBe(2);
    expect(b.Marketing.delivered_or_read).toBe(1);
    expect(b.Marketing.failed).toBe(1);
    expect(b.Utility.total).toBe(1);
    expect(b.Utility.delivered_or_read).toBe(1);
    expect(b.Session.total).toBe(1);
  });
});

describe("applyBroadcastAggregates", () => {
  it("merges broadcast campaign counts into volume tallies", () => {
    const counts = emptyOutboundCounts();
    const breakdown = emptyCategoryBreakdown();
    const categoryByName = new Map([["moonsoon_sale_kn3", "MARKETING"]]);

    applyBroadcastAggregates(
      counts,
      breakdown,
      [
        {
          template_name: "moonsoon_sale_kn3",
          sent_count: 372,
          delivered_count: 371,
          read_count: 287,
          failed_count: 0,
        },
      ],
      categoryByName,
    );

    expect(counts.total).toBe(372);
    expect(counts.delivered_or_read).toBe(371);
    expect(counts.read).toBe(287);
    expect(counts.delivered).toBe(84);
    expect(counts.sent).toBe(1);
    expect(breakdown.Marketing.total).toBe(372);
    expect(breakdown.Marketing.delivered_or_read).toBe(371);
  });
});
