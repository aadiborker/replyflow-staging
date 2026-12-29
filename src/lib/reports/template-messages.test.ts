import { describe, expect, it } from "vitest";
import { emptyCategoryRate } from "@/lib/whatsapp/pricing-estimate";
import {
  aggregateTemplateStatuses,
  applyTemplateCosts,
  buildTemplateMessageReport,
  mergeBroadcastRecipients,
  roundMoney,
} from "./template-messages";

describe("aggregateTemplateStatuses", () => {
  it("counts sent / delivered / read / failed per template", () => {
    const rows = aggregateTemplateStatuses([
      { templateName: "welcome", status: "read" },
      { templateName: "welcome", status: "delivered" },
      { templateName: "welcome", status: "sent" },
      { templateName: "welcome", status: "failed" },
      { templateName: "promo", status: "read" },
    ]);
    const welcome = rows.find((r) => r.templateName === "welcome");
    expect(welcome).toMatchObject({
      sent: 3,
      delivered: 2,
      read: 1,
      failed: 1,
      messages: 4,
    });
    const promo = rows.find((r) => r.templateName === "promo");
    expect(promo).toMatchObject({
      sent: 1,
      delivered: 1,
      read: 1,
      failed: 0,
      messages: 1,
    });
  });
});

describe("mergeBroadcastRecipients", () => {
  it("skips recipients already stored as messages", () => {
    const merged = mergeBroadcastRecipients({
      existing: [{ templateName: "sale", status: "delivered" }],
      countedMessageIds: new Set(["wamid.1"]),
      recipients: [
        {
          templateName: "sale",
          status: "delivered",
          whatsappMessageId: "wamid.1",
        },
        {
          templateName: "sale",
          status: "sent",
          whatsappMessageId: "wamid.2",
        },
      ],
    });
    expect(merged).toHaveLength(2);
    expect(merged[1]).toEqual({ templateName: "sale", status: "sent" });
  });
});

describe("applyTemplateCosts + buildTemplateMessageReport", () => {
  it("applies marketing / utility rates to delivered counts", () => {
    const priced = applyTemplateCosts(
      [
        {
          templateName: "promo",
          sent: 10,
          delivered: 8,
          read: 4,
          failed: 1,
          messages: 11,
        },
        {
          templateName: "order_update",
          sent: 5,
          delivered: 5,
          read: 2,
          failed: 0,
          messages: 5,
        },
      ],
      new Map([
        ["promo", "MARKETING"],
        ["order_update", "UTILITY"],
      ]),
      {
        MARKETING: { unit_cost: 0.8, meta_cost: 0, meta_volume: 0 },
        UTILITY: { unit_cost: 0.1, meta_cost: 0, meta_volume: 0 },
      },
    );

    const promo = priced.find((r) => r.templateName === "promo");
    expect(promo?.unitCost).toBe(0.8);
    expect(promo?.estimatedCost).toBeCloseTo(6.4);
    expect(promo?.category).toBe("MARKETING");

    const report = buildTemplateMessageReport({
      from: "2026-10-01",
      to: "2026-10-31",
      currency: "INR",
      usedRateCardFallback: false,
      rows: priced,
    });
    expect(report.totals.messages).toBe(16);
    expect(report.totals.delivered).toBe(13);
    expect(report.totals.estimatedCost).toBeCloseTo(6.9);
  });

  it("rounds float leftovers to two decimal places", () => {
    expect(roundMoney(0.8631 * 53 + 0.115 * 21)).toBe(48.16);
    const priced = applyTemplateCosts(
      [
        {
          templateName: "promo",
          sent: 53,
          delivered: 53,
          read: 0,
          failed: 0,
          messages: 53,
        },
      ],
      new Map([["promo", "MARKETING"]]),
      {
        MARKETING: { unit_cost: 0.8631, meta_cost: 0, meta_volume: 0 },
        UTILITY: { unit_cost: 0.115, meta_cost: 0, meta_volume: 0 },
      },
    );
    expect(priced[0].estimatedCost).toBe(45.74);
  });

  it("leaves cost empty when the category has no rate", () => {
    const priced = applyTemplateCosts(
      [
        {
          templateName: "otp",
          sent: 2,
          delivered: 2,
          read: 1,
          failed: 0,
          messages: 2,
        },
      ],
      new Map([["otp", "AUTHENTICATION"]]),
      {
        MARKETING: emptyCategoryRate(),
        UTILITY: emptyCategoryRate(),
      },
    );
    expect(priced[0].unitCost).toBeNull();
    expect(priced[0].estimatedCost).toBeNull();
  });
});
