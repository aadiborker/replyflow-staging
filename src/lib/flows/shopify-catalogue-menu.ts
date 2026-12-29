import type { SupabaseClient } from "@supabase/supabase-js";
import type { ShopifyCatalogueProduct } from "@/lib/shopify/catalogue";
import { CAMPCO_SITE, CAMPCO_SNAPSHOT_KEY, CAMPCO_SNAPSHOT_TABLE, type CampcoWebsiteProduct } from "@/lib/shopify/campco-website-catalogue";
import { getShopifyCatalogueShop } from "@/lib/shopify/config";
import { siteUrl } from "@/lib/site";
import { createTrackedOutboundLink } from "@/lib/tracking/tracked-links";
import { campcoShopUrl } from "@/lib/tracking/utm";
import type { FlowRunRow, SendListNodeConfig } from "./types";
import { engineSendInteractiveCarousel, engineSendMedia, engineSendText } from "./meta-send";
import { chocolateSections, websiteSections, viewAllProductsLabel } from "./campco-website-categories";

const CATEGORY_PAGE_SIZE = 6;
const PRODUCT_PAGE_SIZE = 6;

type CatalogueView = { page: number; sectionId?: string };
type MenuRow = SendListNodeConfig["sections"][number]["rows"][number];

const storefrontHandles = new Set<string>([
  "all",
  ...websiteSections.flatMap(([, , handles]) => [...handles]),
]);

function viewReplyId(runId: string, view: CatalogueView): string {
  return `catalogue:${runId}:${view.page}:${encodeURIComponent(view.sectionId ?? "")}`;
}

export function parseCatalogueView(runId: string, replyId: string): CatalogueView | null {
  const [prefix, id, page, section, ...rest] = replyId.split(":");
  if (prefix !== "catalogue" || id !== runId || rest.length || !/^\d{1,6}$/.test(page ?? "") ||
      section === undefined) return null;
  try {
    return { page: Number(page), sectionId: decodeURIComponent(section) || undefined };
  } catch {
    return null;
  }
}

export function buildCatalogueView(
  products: ShopifyCatalogueProduct[],
  runId: string,
  view: CatalogueView,
): { title: string; rows: MenuRow[]; products: ShopifyCatalogueProduct[]; websiteHandle?: string } {
  const row = (title: string, destination: CatalogueView): MenuRow => ({
    title,
    reply_id: viewReplyId(runId, destination),
    next_node_key: "",
  });
  const sections = new Map<string, {
    title: string;
    products: Map<string, ShopifyCatalogueProduct>;
    websiteHandle?: string;
  }>();
  const eclairsAliases = new Set<string>();
  for (const product of products) {
    const memberships = product.shopifyCollections ?? (product.section ? [product.section] : []);
    for (const membership of memberships) {
      const isEclairs = product.shopifyCollections && membership.title.trim().toLowerCase() === "eclairs";
      const id = isEclairs ? "shopify-eclairs" : membership.id;
      if (isEclairs) eclairsAliases.add(membership.id);
      const section = sections.get(id) ?? {
        title: isEclairs ? "Eclairs" : membership.title,
        products: new Map<string, ShopifyCatalogueProduct>(),
        websiteHandle: !isEclairs && "handle" in membership &&
          typeof membership.handle === "string" && /^[a-z0-9-]+$/i.test(membership.handle)
          ? membership.handle : undefined,
      };
      section.products.set(product.id, product);
      sections.set(id, section);
    }
  }

  const sectionId = view.sectionId && eclairsAliases.has(view.sectionId) ? "shopify-eclairs" : view.sectionId;
  const section = sectionId ? sections.get(sectionId) : undefined;
  const sectionTitle = sectionId === "all" ? "View All Products" : section?.title;
  if (sectionId && sectionTitle) {
    const selected = sectionId === "all" ? products : [...(section?.products.values() ?? [])];
    const page = Math.min(view.page, Math.max(0, Math.ceil(selected.length / PRODUCT_PAGE_SIZE) - 1));
    const rows = [row("Back to categories", { page: 0 })];
    if (page > 0) rows.push(row("Previous products", { page: page - 1, sectionId }));
    if ((page + 1) * PRODUCT_PAGE_SIZE < selected.length) {
      rows.push(row("Next products", { page: page + 1, sectionId }));
    }
    return {
      title: sectionTitle,
      rows,
      products: selected.slice(page * PRODUCT_PAGE_SIZE, (page + 1) * PRODUCT_PAGE_SIZE),
      websiteHandle: sectionId === "all" ? "all" : section?.websiteHandle,
    };
  }

  const categories = [...sections].sort(([, a], [, b]) => a.title.localeCompare(b.title));
  const page = Math.min(view.page, Math.max(0, Math.ceil(categories.length / CATEGORY_PAGE_SIZE) - 1));
  const rows = categories.slice(page * CATEGORY_PAGE_SIZE, (page + 1) * CATEGORY_PAGE_SIZE)
    .map(([id, { title }]) => row(title, { page: 0, sectionId: id }));
  rows.push(row("View All Products", { page: 0, sectionId: "all" }));
  if (page > 0) rows.push(row("Previous categories", { page: page - 1 }));
  if ((page + 1) * CATEGORY_PAGE_SIZE < categories.length) {
    rows.push(row("Next categories", { page: page + 1 }));
  }
  return { title: "Browse products", rows, products: [] };
}

export function buildCampcoWebsiteView(products: CampcoWebsiteProduct[], runId: string, view: CatalogueView) {
  const row = (title: string, sectionId?: string, page = 0): MenuRow => ({
    title, reply_id: viewReplyId(runId, { sectionId, page }), next_node_key: "",
  });
  const handles = new Set(products.flatMap((product) => product.collections));
  const known = new Set<string>(websiteSections.flatMap(([, , collections]) => [...collections]));
  const extra = [...handles].filter((handle) => !known.has(handle)).sort();
  const sorted = [...products].sort((a, b) => Number(b.available) - Number(a.available));
  const sectionId = view.sectionId;

  if (sectionId === "chocolate-menu") {
    return {
      title: "Chocolates & Treats",
      rows: [
        ...chocolateSections.filter(([id]) => handles.has(id) || (id === "eclairs" && handles.has("eclairs-1")))
          .map(([id, title]) => row(title, id)),
        row("Back to categories"),
      ],
      products: [],
    };
  }
  if (sectionId === "more-collections" && extra.length) {
    const page = Math.min(view.page, Math.ceil(extra.length / CATEGORY_PAGE_SIZE) - 1);
    const rows = extra.slice(page * CATEGORY_PAGE_SIZE, (page + 1) * CATEGORY_PAGE_SIZE)
      .map((id) => row(collectionTitle(id), id));
    if (page > 0) rows.push(row("Previous collections", sectionId, page - 1));
    if ((page + 1) * CATEGORY_PAGE_SIZE < extra.length) rows.push(row("Next collections", sectionId, page + 1));
    rows.push(row("Back to categories"));
    return { title: "More collections", rows, products: [] };
  }

  const group = websiteSections.find(([id]) => id === sectionId);
  const collection = sectionId && handles.has(sectionId) ? sectionId
    : sectionId === "eclairs" && handles.has("eclairs-1") ? "eclairs-1" : undefined;
  if (sectionId === "all" || group || collection) {
    const members = new Set<string>(group?.[2] ??
      (sectionId === "eclairs" ? ["eclairs", "eclairs-1"] : collection ? [collection] : []));
    const title = group?.[1] ?? chocolateSections.find(([id]) => id === sectionId)?.[1] ??
      (collection ? collectionTitle(collection) : "View All Products");
    const selected = sectionId === "all" ? sorted : sorted.filter((product) =>
      product.collections.some((id) => members.has(id)),
    );
    const page = Math.min(view.page, Math.max(0, Math.ceil(selected.length / PRODUCT_PAGE_SIZE) - 1));
    const rows = [row("Back to categories")];
    if (page > 0) rows.push(row("Previous products", sectionId, page - 1));
    if ((page + 1) * PRODUCT_PAGE_SIZE < selected.length) rows.push(row("Next products", sectionId, page + 1));
    const websiteHandle = collection ?? (sectionId === "all" ? "all" : group?.[2].length === 1 ? group[2][0] : undefined);
    if (websiteHandle) rows.push(row("Open on website", `website/${websiteHandle}`));
    return { title, rows, products: selected.slice(page * PRODUCT_PAGE_SIZE, (page + 1) * PRODUCT_PAGE_SIZE), websiteHandle };
  }

  const rows = websiteSections.filter(([, , collections]) => collections.some((id) => handles.has(id)))
    .map(([id, title]) => row(title, id));
  rows.push(row(viewAllProductsLabel, "all"));
  if (extra.length) rows.push(row("More collections", "more-collections"));
  return { title: "Browse products", rows, products: [] };
}

function collectionTitle(handle: string): string {
  return handle.split("-").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
}

export function buildCampcoWebsiteFallback(runId: string, view: CatalogueView): MenuRow[] {
  const row = (title: string, sectionId?: string): MenuRow => ({
    title,
    reply_id: viewReplyId(runId, { page: 0, sectionId }),
    next_node_key: "",
  });
  if (view.sectionId === "chocolate-menu") {
    return [
      ...chocolateSections.map(([id, title]) => row(title, `website/${id}`)),
      row("Back to categories"),
    ];
  }
  return [
    ...websiteSections.map(([id, title]) => row(
      title,
      id === "chocolate-menu" ? id : `website/${id}`,
    )),
    row(viewAllProductsLabel, "website/all"),
  ];
}

async function loadCatalogue(db: SupabaseClient, accountId: string) {
  const shop = getShopifyCatalogueShop();
  if (!shop) return null;
  const { data: connection, error: connectionError } = await db
    .from("shopify_connections").select("id").eq("account_id", accountId).eq("shop_domain", shop).maybeSingle();
  if (connectionError) throw connectionError;
  if (!connection) return null;
  const { data: snapshot, error } = await db
    .from("shopify_catalogues").select("products").eq("connection_id", connection.id)
    .eq("shop_domain", shop).not("synced_at", "is", null).maybeSingle();
  if (error) throw error;
  return (snapshot?.products as ShopifyCatalogueProduct[] | undefined) ?? null;
}

function productLabel(product: ShopifyCatalogueProduct): string {
  const { minVariantPrice: min, maxVariantPrice: max } = product.priceRangeV2;
  const format = new Intl.NumberFormat("en-IN", { style: "currency", currency: min.currencyCode });
  const price = min.amount === max.amount ? format.format(Number(min.amount)) : `From ${format.format(Number(min.amount))}`;
  return `${product.title.slice(0, 110)}\n${price}${"available" in product && !product.available ? "\nSold out" : ""}`;
}

export async function renderShopifyCatalogue(
  db: SupabaseClient,
  run: FlowRunRow,
  config: SendListNodeConfig,
  view: CatalogueView,
): Promise<SendListNodeConfig | null> {
  let catalogue: ShopifyCatalogueProduct[] | null = null;
  let websiteCatalogue: CampcoWebsiteProduct[] | null = null;
  try {
    if (config.campco_website_catalogue) {
      const { data, error } = await db.from(CAMPCO_SNAPSHOT_TABLE).select("products")
        .match(CAMPCO_SNAPSHOT_KEY).not("synced_at", "is", null).maybeSingle();
      if (error) throw error;
      websiteCatalogue = (data?.products as CampcoWebsiteProduct[] | undefined) ?? null;
      catalogue = websiteCatalogue;
    } else {
      catalogue = await loadCatalogue(db, run.account_id);
    }
  } catch (error) {
    console.error("[flows] Shopify catalogue lookup failed", error);
  }
  if (!catalogue?.length && !config.campco_website_catalogue) {
    return {
      ...config,
      text: "The WhatsApp catalogue is currently unavailable. Browse CAMPCO products at https://campcocart.com.",
      button_label: "Website options",
    };
  }
  const context = {
      accountId: run.account_id,
      userId: run.user_id,
      conversationId: run.conversation_id!,
      contactId: run.contact_id!,
  };
  const webCollection = config.campco_website_catalogue &&
    view.sectionId?.match(/^website\/([a-z0-9-]+)$/i)?.[1];
  if (webCollection && (webCollection === "all" ||
      storefrontHandles.has(webCollection) ||
      websiteCatalogue?.some((product) => product.collections.includes(webCollection)))) {
    await engineSendText({
      ...context, text: `Browse CAMPCO products here: ${CAMPCO_SITE}/collections/${webCollection}`,
    });
    return null;
  }
  if (!catalogue?.length) {
    return {
      ...config,
      text: "Choose a category to browse on CAMPCO Cart.",
      button_label: "Browse categories",
      sections: [{ rows: [
        ...buildCampcoWebsiteFallback(run.id, view),
        ...config.sections.flatMap(({ rows }) => rows),
      ] }],
    };
  }
  const menu = websiteCatalogue
    ? buildCampcoWebsiteView(websiteCatalogue, run.id, view)
    : buildCatalogueView(catalogue, run.id, view);
  const websiteHandle = "websiteHandle" in menu && typeof menu.websiteHandle === "string" ? menu.websiteHandle : undefined;
  const collectionLink = websiteHandle ? `${CAMPCO_SITE}/collections/${websiteHandle}` : undefined;
  let productTextFailed = false;
  let singleProductText: string | undefined;
  let productListText: string | undefined;

  if (menu.products.length) {
    const destinations = menu.products.map((product) => campcoShopUrl(product.onlineStoreUrl));
    const { data: trackedLinks } = await db.from("tracked_outbound_links")
      .select("code, destination_url")
      .eq("account_id", run.account_id).eq("flow_id", run.flow_id)
      .eq("source_kind", "flow_carousel").in("destination_url", destinations);
    const existingCodes = new Map(trackedLinks?.map((link) => [link.destination_url, link.code]));

    const cards = await Promise.all(menu.products.map(async (product, index) => {
      const destinationUrl = destinations[index];
      let url = destinationUrl;
      const code = existingCodes.get(destinationUrl);
      try {
        if (code) {
          url = siteUrl(`/l/${code}`);
        } else {
          const { trackedUrl } = await createTrackedOutboundLink(db, {
            accountId: run.account_id,
            flowId: run.flow_id,
            destinationUrl,
            label: product.title,
          });
          url = trackedUrl;
        }
      } catch (error) {
        console.error("[flows] Shopify product link tracking failed", error);
      }
      return {
        imageUrl: product.featuredImage?.url ?? "",
        bodyText: productLabel(product),
        displayText: websiteCatalogue ? "View product" : "Buy",
        url,
      };
    }));
    const carouselCards = cards.filter(({ imageUrl }) => /^https:\/\//i.test(imageUrl));
    let textCards = cards;
    if (cards.length === 1) {
      const [card] = cards;
      singleProductText = `${card.bodyText}\n${card.displayText}: ${card.url}`;
      textCards = [];
      if (/^https:\/\//i.test(card.imageUrl)) {
        await engineSendMedia({ ...context, kind: "image", link: card.imageUrl }).catch((error) => {
          console.error("[flows] CAMPCO product image failed", error);
        });
      }
    }
    if (carouselCards.length >= 2) {
      try {
        await engineSendInteractiveCarousel({ ...context, bodyText: menu.title, cards: carouselCards });
        textCards = cards.filter((card) => !carouselCards.includes(card));
      } catch (error) {
        console.error("[flows] Shopify product carousel failed", error);
      }
    }
    if (textCards.length) {
      if (config.shopify_catalogue && collectionLink) {
        productListText = textCards.map((card) => card.bodyText).join("\n\n");
      } else {
        try {
          await engineSendText({
            ...context,
            text: textCards.map((card) => `${card.bodyText}\n${card.displayText}: ${card.url}`).join("\n\n"),
          });
          if (textCards.length === 1 && /^https:\/\//i.test(textCards[0].imageUrl)) {
            await engineSendMedia({ ...context, kind: "image", link: textCards[0].imageUrl }).catch((error) => {
              console.error("[flows] Shopify product image failed", error);
            });
          }
        } catch (error) {
          if (!websiteCatalogue) throw error;
          productTextFailed = true;
          console.error("[flows] CAMPCO product details could not be sent", error);
        }
      }
    }
  }
  return {
    ...config,
    text: singleProductText ?? (productTextFailed || (websiteCatalogue && collectionLink && !menu.products.length)
      ? `${menu.title}: Product details are unavailable in WhatsApp right now.${collectionLink ? ` Browse the collection: ${collectionLink}` : ""}`
      : menu.products.length && config.shopify_catalogue && collectionLink
        ? [menu.title, productListText, `Browse on CAMPCO Cart: ${collectionLink}`].filter(Boolean).join("\n\n")
      : menu.products.length ? "Browse more products or return to categories."
      : websiteCatalogue && menu.title !== "Browse products" ? menu.title
      : config.text),
    sections: [{ rows: [...menu.rows, ...config.sections.flatMap(({ rows }) => rows)] }],
  };
}
