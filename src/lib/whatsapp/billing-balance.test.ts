import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BillingBalanceError,
  deriveAmountUsed,
  fetchWhatsAppBillingBalance,
  mapCreditLineToBalance,
  pickWhatsAppCreditLine,
} from "./billing-balance";

describe("pickWhatsAppCreditLine", () => {
  it("prefers WHATSAPP_BUSINESS over other credit types", () => {
    const picked = pickWhatsAppCreditLine([
      {
        id: "1",
        credit_type: "ADS_BUSINESS",
        credit_available: { amount: "9.00", currency: "USD" },
      },
      {
        id: "2",
        credit_type: "WHATSAPP_BUSINESS",
        credit_available: { amount: "38.84", currency: "INR" },
      },
    ]);
    expect(picked?.id).toBe("2");
  });

  it("returns null when no lines", () => {
    expect(pickWhatsAppCreditLine([])).toBeNull();
  });
});

describe("deriveAmountUsed", () => {
  it("uses max_balance - credit_available when both present", () => {
    expect(
      deriveAmountUsed({
        id: "1",
        credit_available: { amount: "40.00" },
        max_balance: { amount: "100.00" },
      }),
    ).toBe("60.00");
  });

  it("falls back to balance outstanding", () => {
    expect(
      deriveAmountUsed({
        id: "1",
        credit_available: { amount: "40.00" },
        balance: { amount: "12.50" },
      }),
    ).toBe("12.50");
  });
});

describe("mapCreditLineToBalance", () => {
  it("maps credit_available and used to BillingBalance", () => {
    const bal = mapCreditLineToBalance({
      id: "2",
      credit_type: "WHATSAPP_BUSINESS",
      credit_available: { amount: "38.84", currency: "INR" },
      max_balance: { amount: "100.00", currency: "INR" },
    });
    expect(bal.amount).toBe("38.84");
    expect(bal.amount_used).toBe("61.16");
    expect(bal.max_balance).toBe("100.00");
    expect(bal.currency).toBe("INR");
    expect(bal.source).toBe("extendedcredits.credit_available");
    expect(bal.tax_estimated).toBeNull();
    expect(bal.fetched_at).toMatch(/^\d{4}-/);
  });

  it("throws no_credit_line when credit_available missing", () => {
    expect(() =>
      mapCreditLineToBalance({
        id: "2",
        credit_type: "WHATSAPP_BUSINESS",
      }),
    ).toThrow(BillingBalanceError);
  });
});

describe("fetchWhatsAppBillingBalance", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("resolves WABA owner business then extendedcredits", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: "waba-1",
            currency: "INR",
            owner_business_info: { id: "biz-1", name: "Acme" },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              {
                id: "credit-1",
                credit_type: "WHATSAPP_BUSINESS",
                credit_available: { amount: "38.84", currency: "INR" },
                max_balance: { amount: "100.00", currency: "INR" },
              },
            ],
          }),
          { status: 200 },
        ),
      );

    const result = await fetchWhatsAppBillingBalance({
      accessToken: "tok",
      wabaId: "waba-1",
    });
    expect(result.amount).toBe("38.84");
    expect(result.amount_used).toBe("61.16");
    expect(result.currency).toBe("INR");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const firstUrl = String(fetchMock.mock.calls[0][0]);
    expect(firstUrl).toContain("/waba-1?");
    expect(firstUrl).toContain("owner_business_info");
  });

  it("maps Meta OAuth/permission errors to meta_permission", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: { message: "(#200) Requires business_management", code: 200 },
        }),
        { status: 403 },
      ),
    );
    await expect(
      fetchWhatsAppBillingBalance({ accessToken: "tok", wabaId: "waba-1" }),
    ).rejects.toMatchObject({ code: "meta_permission" });
  });

  it("maps BSP requirement to meta_bsp_required", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: {
            message:
              "You do not have permission to perform this action. This action requires that the Business that owns this App is a Business Solution Provider for WhatsApp.",
            code: 200,
          },
        }),
        { status: 403 },
      ),
    );
    await expect(
      fetchWhatsAppBillingBalance({ accessToken: "tok", wabaId: "waba-1" }),
    ).rejects.toMatchObject({ code: "meta_bsp_required" });
  });
});
