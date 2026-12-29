import { describe, expect, it } from "vitest";
import { formatIsoRangeLabel, lastNRange, toIsoDateLocal } from "./date-range";

const now = new Date(2026, 10, 2); // 2 Nov 2026 local

describe("lastNRange", () => {
  it("makes 1 day today only", () => {
    expect(lastNRange(1, "day", now)).toEqual({
      from: "2026-11-02",
      to: "2026-11-02",
    });
  });

  it("makes 3 days inclusive of today", () => {
    expect(lastNRange(3, "day", now)).toEqual({
      from: "2026-10-31",
      to: "2026-11-02",
    });
  });

  it("makes 1 week inclusive of today", () => {
    expect(lastNRange(1, "week", now)).toEqual({
      from: "2026-10-27",
      to: "2026-11-02",
    });
  });

  it("makes 2 weeks inclusive of today", () => {
    expect(lastNRange(2, "week", now)).toEqual({
      from: "2026-10-20",
      to: "2026-11-02",
    });
  });

  it("makes 1 calendar month", () => {
    expect(lastNRange(1, "month", now)).toEqual({
      from: "2026-10-02",
      to: "2026-11-02",
    });
  });

  it("makes 1 calendar year", () => {
    expect(lastNRange(1, "year", now)).toEqual({
      from: "2025-11-02",
      to: "2026-11-02",
    });
  });

  it("clamps amount to at least 1", () => {
    expect(lastNRange(0, "week", now)).toEqual(lastNRange(1, "week", now));
  });
});

describe("formatIsoRangeLabel", () => {
  it("joins from and to", () => {
    expect(formatIsoRangeLabel("2026-10-27", "2026-11-02")).toContain("→");
    expect(toIsoDateLocal(now)).toBe("2026-11-02");
  });
});
