import { describe, expect, it } from "vitest";
import { DKR_SHOP } from "./dkr-shop-template";
import { getFlowTemplate } from "./templates";
import { validateFlowForActivation } from "./validate";

describe("DKR shop template", () => {
  it("is registered and starts on keyword DKR only", () => {
    const t = getFlowTemplate("dkr_shop");
    expect(t).not.toBeNull();
    expect(t!.slug).toBe("dkr_shop");
    expect(t!.entry_node_id).toBe("start");
    expect(DKR_SHOP.trigger_config).toMatchObject({
      keywords: ["DKR"],
      match_type: "word",
    });
    expect(
      DKR_SHOP.nodes.find((n) => n.node_key === "start")?.config,
    ).toMatchObject({ next_node_key: "welcome" });
  });

  it("welcome offers Product category and Explore", () => {
    const welcome = DKR_SHOP.nodes.find((n) => n.node_key === "welcome");
    expect(welcome?.node_type).toBe("send_buttons");
    const titles =
      (
        welcome?.config as {
          buttons?: Array<{ title?: string; next_node_key?: string }>;
        }
      ).buttons?.map((b) => b.title) ?? [];
    expect(titles).toEqual(["Product category", "Explore"]);
  });

  it("lists categories with 3 product cards + Explore more as the next carousel card", () => {
    const categories = DKR_SHOP.nodes.find((n) => n.node_key === "categories");
    expect(categories?.node_type).toBe("send_list");
    const rows =
      (
        categories?.config as {
          sections?: Array<{ rows?: Array<{ title?: string }> }>;
        }
      ).sections?.[0]?.rows ?? [];
    expect(rows.map((r) => r.title)).toEqual([
      "Locks & Handles",
      "Hotel Locks",
      "Digital Locks",
      "Door Hardware",
      "Hotel Accessories",
      "Systems & Spares",
    ]);

    const categoryKeys = [
      "locks",
      "hotel",
      "digital",
      "hardware",
      "accessories",
      "systems",
    ] as const;
    const searchByKey: Record<(typeof categoryKeys)[number], RegExp> = {
      locks: /search=Handle/,
      hotel: /search=Hotel(\+|%20)Locks/,
      digital: /search=Digital/,
      hardware: /search=Door/,
      accessories: /search=Hotel(?!(\+|%20)Locks)/,
      systems: /search=Elevator/,
    };

    const carousels = DKR_SHOP.nodes.filter((n) => n.node_type === "send_carousel");
    expect(carousels.length).toBe(6);
    for (const key of categoryKeys) {
      const picks = DKR_SHOP.nodes.find((n) => n.node_key === `${key}_picks`);
      const cards =
        (
          picks?.config as {
            cards?: Array<{
              image_url?: string;
              body?: string;
              button_label?: string;
              button_url?: string;
            }>;
          }
        ).cards ?? [];
      expect(cards, key).toHaveLength(4);
      for (const card of cards) {
        expect(card.image_url).toMatch(/^https:\/\/dkr-trading1\.odoo\.com\//);
        expect(card.body).toBeTruthy();
      }
      const explore = cards[3];
      expect(explore?.button_label).toBe("Explore more");
      expect(explore?.body).toMatch(/Explore more/i);
      expect(String(explore?.button_url)).toMatch(searchByKey[key]);

      const after = DKR_SHOP.nodes.find((n) => n.node_key === `after_${key}`);
      expect(String((after?.config as { text?: string }).text ?? "")).toMatch(
        /Want to see more/i,
      );
      const titles =
        (
          after?.config as {
            buttons?: Array<{ title?: string }>;
          }
        ).buttons?.map((b) => b.title) ?? [];
      expect(titles).toEqual(["Categories", "Thank you"]);
      expect(
        (picks?.config as { next_node_key?: string }).next_node_key,
      ).toBe(`after_${key}`);
      expect(DKR_SHOP.nodes.some((n) => n.node_key === `see_${key}`)).toBe(
        false,
      );
    }

    const hotelPicks = DKR_SHOP.nodes.find((n) => n.node_key === "hotel_picks");
    const hotelBodies =
      (
        hotelPicks?.config as {
          cards?: Array<{ body?: string }>;
        }
      ).cards?.map((c) => c.body ?? "") ?? [];
    expect(hotelBodies.some((b) => /D102/i.test(b))).toBe(true);
    expect(hotelBodies.some((b) => /MIFARE|Encoder/i.test(b))).toBe(false);

    const explore = DKR_SHOP.nodes.find((n) => n.node_key === "explore_shop");
    expect(String((explore?.config as { buy_url?: string }).buy_url)).toContain(
      "dkr-trading1.odoo.com/shop",
    );
    expect(DKR_SHOP.nodes.some((n) => n.node_key === "thanks")).toBe(true);
    expect(DKR_SHOP.nodes.some((n) => n.node_key === "end")).toBe(true);
  });

  it("passes activation validation", () => {
    const issues = validateFlowForActivation(
      {
        name: DKR_SHOP.name,
        trigger_type: DKR_SHOP.trigger_type,
        trigger_config: DKR_SHOP.trigger_config,
        entry_node_id: DKR_SHOP.entry_node_id,
      },
      DKR_SHOP.nodes.map((n) => ({
        node_key: n.node_key,
        node_type: n.node_type,
        config: n.config as Record<string, unknown>,
      })),
    );
    const errors = issues.filter((i) => i.severity === "error");
    expect(errors).toEqual([]);
  });
});

