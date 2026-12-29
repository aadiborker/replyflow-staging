import { describe, expect, it } from "vitest";
import { CAMPCO_SHOP } from "./campco-shop-template";
import { shouldRestartOnKeyword } from "./engine";
import { getFlowTemplate } from "./templates";
import { validateFlowForActivation } from "./validate";

describe("CAMPCO shop template", () => {
  it("offers the product menu and a team handoff after an exact greeting", () => {
    const t = getFlowTemplate("campco_shop");
    expect(t).not.toBeNull();
    expect(t!.slug).toBe("campco_shop");
    expect(t!.entry_node_id).toBe("start");
    expect(CAMPCO_SHOP.name).toMatch(/CAMPCO Cart/i);
    expect(
      CAMPCO_SHOP.nodes.find((n) => n.node_key === "start")?.config,
    ).toMatchObject({ next_node_key: "campco_welcome" });
    expect(t!.trigger_config).toMatchObject({ match_type: "exact" });
    expect(t!.fallback_policy).toMatchObject({ on_unknown_reply: "ignore" });
    expect(t!.nodes.find((node) => node.node_key === "campco_welcome")?.config).toMatchObject({
      buttons: [
        { title: "Our Products", next_node_key: "home" },
        { title: "Chat with our team", next_node_key: "campco_chat_ack" },
      ],
    });
    expect(t!.nodes.find((node) => node.node_key === "campco_chat_ack")?.config)
      .toMatchObject({ next_node_key: "campco_chat_handoff" });
    expect(t!.nodes.find((node) => node.node_key === "campco_chat_handoff")?.node_type)
      .toBe("handoff");
  });

  it("restarts on Hi during an active run and ignores ordinary questions", () => {
    const flow = { ...CAMPCO_SHOP, status: "active" } as const;
    expect(shouldRestartOnKeyword({ text: "Hi", flow })).toBe(true);
    expect(shouldRestartOnKeyword({ text: "Hi, are you available in Gujarat?", flow })).toBe(false);
    expect(flow.fallback_policy).toMatchObject({ on_unknown_reply: "ignore" });
  });

  it("Home menu mirrors website header departments", () => {
    const home = CAMPCO_SHOP.nodes.find((n) => n.node_key === "home");
    expect(home?.node_type).toBe("send_list");
    expect(home?.config.text).toMatch(/^Browse our products below/);
    const titles =
      (
        home?.config as {
          sections?: Array<{ rows?: Array<{ title?: string }> }>;
        }
      ).sections?.[0]?.rows?.map((r) => r.title) ?? [];
    expect(titles).toEqual([
      "Oil",
      "Spices",
      "Baking",
      "Chocolates",
      "Best Sellers",
      "Mouth Freshener",
      "Industrial Products",
      "Open full website",
      "Track my order",
    ]);
  });

  it("sends only the storefront link for Open full website", () => {
    const website = CAMPCO_SHOP.nodes.find((node) => node.node_key === "see_store");
    expect(website?.node_type).toBe("send_message");
    expect(website?.config).toEqual({
      text: "Open the full CAMPCO website here: https://campcocart.com",
    });
  });

  it("Track my order looks up Shopify by order number", () => {
    const status = CAMPCO_SHOP.nodes.find((n) => n.node_key === "order_status");
    expect(status?.node_type).toBe("send_message");
    expect(status?.config).toMatchObject({
      shopify_order_status_from_var: "order_id",
    });
    const ask = CAMPCO_SHOP.nodes.find((n) => n.node_key === "ask_order");
    expect(String((ask?.config as { prompt_text?: string })?.prompt_text)).toMatch(
      /Track it here/i,
    );
    expect(
      CAMPCO_SHOP.nodes.some((n) => n.node_key === "help_menu"),
    ).toBe(false);
  });

  it("ends website link branches without repeating a menu", () => {
    const links = CAMPCO_SHOP.nodes.filter(({ node_key }) => node_key.startsWith("see_"));
    expect(links).toHaveLength(14);
    for (const { config } of links) expect(config).not.toHaveProperty("next_node_key");
  });

  it("Chocolates is a website-style submenu", () => {
    const menu = CAMPCO_SHOP.nodes.find((n) => n.node_key === "chocolates_menu");
    const titles =
      (
        menu?.config as {
          sections?: Array<{ rows?: Array<{ title?: string }> }>;
        }
      ).sections?.[0]?.rows?.map((r) => r.title) ?? [];
    expect(titles).toEqual(
      expect.arrayContaining([
        "Premium Chocolates",
        "Choco Treats",
        "Dark Chocolate",
        "Gift Boxes",
        "Drinking Chocolate",
        "Eclairs",
        "All chocolates online",
        "← Home",
      ]),
    );
  });

  it("uses image carousels with UTM product/collection links", () => {
    const carousels = CAMPCO_SHOP.nodes.filter(
      (n) => n.node_type === "send_carousel",
    );
    expect(carousels.length).toBeGreaterThanOrEqual(8);
    for (const n of carousels) {
      const cfg = n.config as {
        cards?: Array<{ image_url?: string; button_url?: string }>;
      };
      expect((cfg.cards ?? []).length).toBeGreaterThanOrEqual(2);
      expect((cfg.cards ?? []).length).toBeLessThanOrEqual(10);
      for (const c of cfg.cards ?? []) {
        expect(c.image_url).toMatch(/^https:\/\/cdn\.shopify\.com\//);
        expect(c.button_url).toMatch(/^https:\/\/campcocart\.com\//);
        expect(c.button_url).toMatch(/utm_source=whatsapp/);
        expect(c.button_url).toMatch(/utm_campaign=shop/);
      }
    }
  });

  it("offers See all online back to Home or Chocolates", () => {
    const afterOil = CAMPCO_SHOP.nodes.find((n) => n.node_key === "after_oil");
    const btns =
      (
        afterOil?.config as {
          buttons?: Array<{ title?: string; next_node_key?: string }>;
        }
      ).buttons ?? [];
    expect(btns.find((b) => b.title === "See all online")?.next_node_key).toBe(
      "see_oil",
    );
    expect(btns.find((b) => b.title === "Home")?.next_node_key).toBe("home");
  });

  it("passes activation validation", () => {
    const issues = validateFlowForActivation(
      {
        name: CAMPCO_SHOP.name,
        trigger_type: CAMPCO_SHOP.trigger_type,
        trigger_config: CAMPCO_SHOP.trigger_config,
        entry_node_id: CAMPCO_SHOP.entry_node_id,
      },
      CAMPCO_SHOP.nodes.map((n) => ({
        node_key: n.node_key,
        node_type: n.node_type,
        config: n.config as Record<string, unknown>,
      })),
    );
    const errors = issues.filter((i) => i.severity === "error");
    expect(errors).toEqual([]);
  });
});
