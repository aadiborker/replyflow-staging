import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  aggregateCategoryRates,
  assembleMessageCostEstimate,
  buildCategoryEstimate,
  fetchCategoryRates,
  sumEstimatedTotal,
} from "./pricing-estimate";

describe("aggregateCategoryRates", () => {
  it("derives unit cost from REGULAR marketing/utility points", () => {
    const rates = aggregateCategoryRates([
      {
        pricing_category: "MARKETING",
        pricing_type: "REGULAR",
        volume: 10,
        cost: 25,
      },
      {
        pricing_category: "UTILITY",
        pricing_type: "REGULAR",
        volume: 4,
        cost: 2,
      },
      {
        pricing_category: "UTILITY",
        pricing_type: "FREE_CUSTOMER_SERVICE",
        volume: 20,
        cost: 0,
      },
    ]);
    expect(rates.MARKETING.unit_cost).toBe(2.5);
    expect(rates.UTILITY.unit_cost).toBe(0.5);
    expect(rates.UTILITY.meta_volume).toBe(4);
  });
});

describe("buildCategoryEstimate / sumEstimatedTotal", () => {
  it("multiplies unit cost by message count", () => {
    const marketing = buildCategoryEstimate(
      { unit_cost: 2.5, meta_cost: 25, meta_volume: 10 },
      8,
    );
    const utility = buildCategoryEstimate(
      { unit_cost: 0.5, meta_cost: 2, meta_volume: 4 },
      3,
    );
    expect(marketing.estimated_cost).toBe(20);
    expect(utility.estimated_cost).toBe(1.5);
    expect(sumEstimatedTotal(marketing, utility)).toBe(21.5);
  });

  it("leaves estimate null when unit cost unknown", () => {
    const row = buildCategoryEstimate(
      { unit_cost: null, meta_cost: 0, meta_volume: 0 },
      5,
    );
    expect(row.estimated_cost).toBeNull();
  });
});

describe("assembleMessageCostEstimate", () => {
  it("builds the Reports DTO", () => {
    const dto = assembleMessageCostEstimate({
      currency: "INR",
      from: "01/09/2026",
      to: "07/09/2026",
      rates: {
        MARKETING: { unit_cost: 1, meta_cost: 10, meta_volume: 10 },
        UTILITY: { unit_cost: 0.25, meta_cost: 1, meta_volume: 4 },
      },
      marketingCount: 2,
      utilityCount: 4,
    });
    expect(dto.marketing.estimated_cost).toBe(2);
    expect(dto.utility.estimated_cost).toBe(1);
    expect(dto.estimated_total).toBe(3);
    expect(dto.currency).toBe("INR");
    expect(dto.used_rate_card_fallback).toBe(false);
  });
});

describe("isPartnerBillingBlockedMessage", () => {
  it("detects Meta partner/BSP billing blocks", async () => {
    const { isPartnerBillingBlockedMessage } = await import("./pricing-estimate");
    expect(
      isPartnerBillingBlockedMessage(
        "Application does not have permission for this action — ಪಾಲುದಾರರ ಮೂಲಕ",
      ),
    ).toBe(true);
    expect(isPartnerBillingBlockedMessage("(#200) Requires business_management")).toBe(
      false,
    );
  });
});

describe("resolveCategoryRates", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("falls back to India list rates when Meta blocks partner billing", async () => {
    const { resolveCategoryRates, INDIA_LIST_RATES_INR } = await import(
      "./pricing-estimate"
    );
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              message: "Application does not have permission for this action",
              error_user_msg:
                "Costs are not shown for businesses billed through a partner (BSP).",
            },
          }),
          { status: 403 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ currency: "INR" }), { status: 200 }),
      );

    const result = await resolveCategoryRates({
      accessToken: "tok",
      wabaId: "waba-1",
      startSec: 1,
      endSec: 2,
    });
    expect(result.used_rate_card_fallback).toBe(true);
    expect(result.rates.MARKETING.unit_cost).toBe(INDIA_LIST_RATES_INR.MARKETING);
    expect(result.rates.UTILITY.unit_cost).toBe(INDIA_LIST_RATES_INR.UTILITY);
  });
});

describe("fetchCategoryRates", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("parses pricing_analytics data_points", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          currency: "INR",
          pricing_analytics: {
            data: [
              {
                data_points: [
                  {
                    pricing_category: "MARKETING",
                    pricing_type: "REGULAR",
                    volume: 2,
                    cost: 5,
                  },
                ],
              },
            ],
          },
        }),
        { status: 200 },
      ),
    );

    const { rates, currency } = await fetchCategoryRates({
      accessToken: "tok",
      wabaId: "waba-1",
      startSec: 1,
      endSec: 2,
    });
    expect(currency).toBe("INR");
    expect(rates.MARKETING.unit_cost).toBe(2.5);
    const calledUrl = String(vi.mocked(fetch).mock.calls[0][0]);
    expect(calledUrl).toContain("metric_types(COST,VOLUME)");
    expect(calledUrl).not.toContain("metric_types([COST");
  });
});
