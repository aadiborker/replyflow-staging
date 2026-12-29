import { describe, expect, it, vi } from "vitest";
import type { ShopifyCatalogueProduct } from "@/lib/shopify/catalogue";
import { buildCatalogueView, parseCatalogueView, renderShopifyCatalogue } from "./shopify-catalogue-menu";
import { campcoShopUrl } from "@/lib/tracking/utm";
import { getFlowTemplate } from "./templates";
import { validateFlowForActivation } from "./validate";

const product: ShopifyCatalogueProduct = {
  id: "gid://shopify/Product/1",
  title: "Campco Milk Chocomass",
  handle: "milk-chocomass",
  onlineStoreUrl: "https://campcocart.com/products/milk-chocomass",
  category: null,
  section: null,
  featuredImage: null,
  variants: [],
  priceRangeV2: {
    minVariantPrice: { amount: "100", currencyCode: "INR" },
    maxVariantPrice: { amount: "100", currencyCode: "INR" },
  },
};

describe("CAMPCO dynamic shop", () => {
  it("registers an activatable template with exact greeting and the three welcome options", () => {
    const template = getFlowTemplate("campco_dynamic_shop")!;
    const issues = validateFlowForActivation(
      { ...template, trigger_config: { ...template.trigger_config } },
      template.nodes.map((node) => ({ ...node, config: { ...node.config } })),
    );
    expect(issues.filter((issue) => issue.severity === "error")).toEqual([]);
    expect(template.trigger_config).toMatchObject({
      keywords: ["campcotest"],
      match_type: "exact",
    });
    expect(template.nodes.find(({ node_key }) => node_key === "welcome")?.config).toMatchObject({
      buttons: [
        { title: "Browse products" },
        { title: "Open full website" },
        { title: "Chat with our team" },
      ],
    });
    // Chat is a plain text prompt (no buttons) so customers type instead of tapping away.
    expect(template.nodes.find(({ node_key }) => node_key === "team")).toMatchObject({
      node_type: "collect_input",
      config: {
        prompt_text: "Sure! Type your question here.",
        var_key: "custom_question",
        next_node_key: "team_thanks",
      },
    });
    // Website is a leaf — link text only, no return to the welcome menu.
    expect(template.nodes.find(({ node_key }) => node_key === "website")).toMatchObject({
      node_type: "send_message",
      config: {
        text: "Open the full CAMPCO website here: https://campcocart.com",
      },
    });
    expect(
      (template.nodes.find(({ node_key }) => node_key === "website")?.config as { next_node_key?: string })
        .next_node_key,
    ).toBeUndefined();
  });

  it("moves a formerly uncategorized product into its new section after sync", () => {
    const before = buildCatalogueView([product], "run", { page: 0 });
    expect(before.rows.map(({ title }) => title)).toEqual(["View All Products"]);
    const updated = { ...product, section: { id: "baking-ingredients", title: "Baking Ingredients" } };
    const after = buildCatalogueView([updated], "run", { page: 0 });
    expect(after.rows.map(({ title }) => title)).toEqual(["Baking Ingredients", "View All Products"]);
    const selected = parseCatalogueView("run", after.rows[0].reply_id);
    expect(buildCatalogueView([updated], "run", selected!).products).toEqual([updated]);
    expect(parseCatalogueView("different-run", after.rows[0].reply_id)).toBeNull();
    expect(buildCatalogueView([updated], "run", { page: 0, sectionId: "all" }).products).toEqual([updated]);
    expect(buildCatalogueView([product], "run", selected!).rows.map(({ title }) => title)).toEqual(["View All Products"]);
  });

  it("keeps navigation under WhatsApp's row limit and paginates products", () => {
    const products = Array.from({ length: 20 }, (_, index) => ({
      ...product,
      id: String(index),
      section: { id: `gid://shopify/TaxonomyCategory/${index}`, title: `Category ${index}` },
    }));
    const categoryPage = buildCatalogueView(products, "run", { page: 1 });
    expect(categoryPage.rows).toHaveLength(9); // The template adds the website option.
    expect(parseCatalogueView("run", categoryPage.rows[0].reply_id)?.sectionId)
      .toMatch(/^gid:\/\/shopify\/TaxonomyCategory\//);
    const first = buildCatalogueView(products, "run", { page: 0, sectionId: "all" });
    const next = parseCatalogueView("run", first.rows.find(({ title }) => title === "Next products")!.reply_id);
    expect(buildCatalogueView(products, "run", next!).products[0].id).toBe("6");
  });

  it("uses Shopify collection names and memberships when available", () => {
    const gift = { id: "gid://shopify/Collection/1", title: "Gift Box", handle: "gift-box" };
    const products = [
      { ...product, id: "gift", shopifyCollections: [gift] },
      { ...product, id: "pantry", shopifyCollections: [], section: { id: "old", title: "Old category" } },
    ];
    const root = buildCatalogueView(products, "run", { page: 0 });
    expect(root.rows.map(({ title }) => title)).toEqual(["Gift Box", "View All Products"]);
    const selected = parseCatalogueView("run", root.rows[0].reply_id)!;
    expect(buildCatalogueView(products, "run", selected).products.map(({ id }) => id)).toEqual(["gift"]);
    expect(buildCatalogueView(products, "run", { page: 0, sectionId: "all" }).products).toHaveLength(2);
  });

  it("shows Eclairs once and opens both collections without duplicating products", () => {
    const upper = { id: "gid://shopify/Collection/1", title: "Eclairs", handle: "eclairs" };
    const lower = { id: "gid://shopify/Collection/2", title: "eclairs", handle: "eclairs-1" };
    const products = [
      { ...product, id: "orange", shopifyCollections: [upper, lower] },
      { ...product, id: "other-eclair", shopifyCollections: [lower] },
    ];
    const root = buildCatalogueView(products, "run", { page: 0 });
    expect(root.rows.map(({ title }) => title)).toEqual(["Eclairs", "View All Products"]);
    for (const view of [parseCatalogueView("run", root.rows[0].reply_id)!, { page: 0, sectionId: lower.id }]) {
      expect(buildCatalogueView(products, "run", view).products.map(({ id }) => id)).toEqual(["orange", "other-eclair"]);
    }
  });

  it("includes Best Sellers products and its collection link when a carousel cannot be built", async () => {
    const best = { id: "gid://shopify/Collection/1", title: "Best Sellers", handle: "best-sellers" };
    const products = [
      { ...product, id: "first", title: "First chocobar", shopifyCollections: [best] },
      { ...product, id: "second", title: "Second chocobar", shopifyCollections: [best] },
    ];
    vi.stubEnv("SHOPIFY_CATALOGUE_SHOP", "campco.myshopify.com");
    try {
      const query = (data: unknown) => {
        const builder = {
          select: () => builder, eq: () => builder, not: () => builder,
          maybeSingle: async () => ({ data, error: null }),
          in: async () => ({ data, error: null }),
        };
        return builder;
      };
      const db = { from: vi.fn()
        .mockReturnValueOnce(query({ id: "connection" }))
        .mockReturnValueOnce(query({ products }))
        .mockReturnValueOnce(query([{ code: "product", destination_url: campcoShopUrl(product.onlineStoreUrl) }])) };
      const menu = await renderShopifyCatalogue(db as unknown as Parameters<typeof renderShopifyCatalogue>[0],
        { id: "run" } as Parameters<typeof renderShopifyCatalogue>[1],
        { shopify_catalogue: true, text: "Categories", button_label: "Browse", sections: [] },
        { page: 0, sectionId: best.id });
      expect(menu?.text).toContain("First chocobar");
      expect(menu?.text).toContain("Second chocobar");
      expect(menu?.text).toContain("https://campcocart.com/collections/best-sellers");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
