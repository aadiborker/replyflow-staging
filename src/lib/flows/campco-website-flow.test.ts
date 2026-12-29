import { describe, expect, it, vi } from "vitest";
import type { CampcoWebsiteProduct } from "@/lib/shopify/campco-website-catalogue";
import { buildCampcoWebsiteFallback, buildCampcoWebsiteView, parseCatalogueView, renderShopifyCatalogue } from "./shopify-catalogue-menu";
import { getFlowTemplate } from "./templates";
import { removeLegacyCampcoWebsiteShortcut, validateFlowForActivation } from "./validate";

function product(id: string, collections: string[], available = true): CampcoWebsiteProduct {
  const price = { amount: "100", currencyCode: "INR" };
  return {
    id, title: id, handle: id, collections, available,
    onlineStoreUrl: `https://campcocart.com/products/${id}`,
    category: null, section: null, featuredImage: null, variants: [],
    priceRangeV2: { minVariantPrice: price, maxVariantPrice: price },
  };
}

describe("Campco Flow Website", () => {
  it("includes the only product in the same message as catalogue navigation", async () => {
    const winner = product("Winner Cocoa Beverage Mix", ["drinking-choclate"]);
    const snapshot = {
      select: () => snapshot,
      match: () => snapshot,
      not: () => snapshot,
      maybeSingle: async () => ({ data: { products: [winner] }, error: null }),
    };
    const tracking = {
      select: () => tracking,
      eq: () => tracking,
      in: async () => ({ data: [{ code: "winner", destination_url: expect.any(String) }] }),
    };
    const insert = {
      insert: () => insert,
      select: () => insert,
      single: async () => ({ data: { code: "winner", id: "link" }, error: null }),
    };
    const db = { from: vi.fn().mockReturnValueOnce(snapshot).mockReturnValueOnce(tracking).mockReturnValueOnce(insert) };
    const menu = await renderShopifyCatalogue(db as unknown as Parameters<typeof renderShopifyCatalogue>[0],
      { id: "run" } as Parameters<typeof renderShopifyCatalogue>[1],
      { campco_website_catalogue: true, sections: [], text: "Categories", button_label: "Browse" },
      { page: 0, sectionId: "drinking-choclate" },
    );
    expect(menu?.text).toContain("Winner Cocoa Beverage Mix\n₹100.00");
    expect(menu?.text).toContain("/l/winner");
    expect(menu?.sections[0].rows.map(({ title }) => title)).toEqual(["Back to categories", "Open on website"]);
  });
  it("offers storefront categories before the first successful import", () => {
    const fallback = buildCampcoWebsiteFallback("run", { page: 0 });
    expect(fallback.map(({ title }) => title)).toEqual([
      "Chocolates & Treats", "Gift Boxes", "Drinking Chocolate", "Baking & Cocoa",
      "Oil", "Spices", "Mouth Freshener", "Best Sellers", "View All Products",
    ]);
    const chocolates = parseCatalogueView("run", fallback[0].reply_id)!;
    const darkChocolate = buildCampcoWebsiteFallback("run", chocolates)[0];
    expect(parseCatalogueView("run", darkChocolate.reply_id)?.sectionId).toBe("website/dark-chocolate");
  });

  it("keeps Oil, Spices and Mouth Freshener separate within WhatsApp's menu limit", () => {
    const products = [
      product("chocolate", ["chocolates", "best-sellers"]),
      product("gift", ["gift-box"]),
      product("cocoa", ["drinking-choclate", "cooking-choclate"]),
      product("calpa", ["oil"]),
      product("kala-sona", ["spice"]),
      product("saugandh", ["saugandh-mouth-freshener-80gms"]),
      product("hamper", ["festive-hampers"]),
    ];
    const root = buildCampcoWebsiteView(products, "run", { page: 0 });
    expect(root.rows.map(({ title }) => title)).toEqual([
      "Chocolates & Treats", "Gift Boxes", "Drinking Chocolate", "Baking & Cocoa", "Oil",
      "Spices", "Mouth Freshener", "Best Sellers", "View All Products", "More collections",
    ]);
    for (const [index, productId] of [[4, "calpa"], [5, "kala-sona"], [6, "saugandh"]] as const) {
      const selected = parseCatalogueView("run", root.rows[index].reply_id)!;
      expect(buildCampcoWebsiteView(products, "run", selected).products.map(({ id }) => id)).toEqual([productId]);
    }
  });
  it("registers an activatable flow with Adi as its exact keyword", () => {
    const template = getFlowTemplate("campco_flow_website")!;
    expect(template.name).toBe("Campco Flow Website");
    expect(template.trigger_config).toMatchObject({ keywords: ["Adi"], match_type: "exact" });
    expect(template.nodes.some(({ node_key }) => node_key === "website")).toBe(false);
    expect(validateFlowForActivation(
      { ...template, trigger_config: { ...template.trigger_config } },
      template.nodes.map((node) => ({ ...node, config: { ...node.config } })),
    ).filter(({ severity }) => severity === "error")).toEqual([]);
  });

  it("removes the old homepage shortcut from saved website flows", () => {
    const nodes = [
      { node_key: "catalogue", node_type: "send_list", config: {
        campco_website_catalogue: true,
        sections: [{ rows: [
          { reply_id: "website", title: "Open full website", next_node_key: "website" },
          { reply_id: "help", title: "Get help", next_node_key: "help" },
        ] }],
      } },
      { node_key: "website", node_type: "send_message", config: {
        text: "Open the full CAMPCO website here: https://campcocart.com",
      } },
    ];
    const normalized = removeLegacyCampcoWebsiteShortcut(nodes);
    expect(normalized.map(({ node_key }) => node_key)).toEqual(["catalogue"]);
    expect(normalized[0].config.sections).toEqual([{ rows: [
      { reply_id: "help", title: "Get help", next_node_key: "help" },
    ] }]);
  });

  it("builds nested and seasonal categories and lists in-stock products first", () => {
    const products = [
      product("sold-out", ["dark-chocolate", "chocolates"], false),
      product("in-stock", ["dark-chocolate", "chocolates", "best-sellers"]),
      product("hamper", ["festive-hampers"]),
      product("uncategorized", []),
    ];
    const root = buildCampcoWebsiteView(products, "run", { page: 0 });
    expect(root.rows.map(({ title }) => title)).toEqual([
      "Chocolates & Treats", "Best Sellers", "View All Products", "More collections",
    ]);
    const chocolates = buildCampcoWebsiteView(products, "run", parseCatalogueView("run", root.rows[0].reply_id)!);
    expect(chocolates.rows.map(({ title }) => title)).toEqual([
      "Dark Chocolate", "All chocolates", "Back to categories",
    ]);
    const dark = buildCampcoWebsiteView(products, "run", { page: 0, sectionId: "dark-chocolate" });
    expect(dark.products.map(({ id }) => id)).toEqual(["in-stock", "sold-out"]);
    const more = buildCampcoWebsiteView(products, "run", { page: 0, sectionId: "more-collections" });
    expect(more.rows[0].title).toBe("Festive Hampers");
    expect(buildCampcoWebsiteView(products, "run", { page: 0, sectionId: "all" }).products).toHaveLength(4);
  });
});
