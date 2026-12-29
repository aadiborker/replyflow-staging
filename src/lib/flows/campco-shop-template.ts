/**
 * CAMPCO WhatsApp shop — redesigned to mirror campcocart.com.
 *
 * Mental model = the website:
 *   Home (main menu) → header categories → product shelf → full collection online
 *   + Best Sellers, Track order, Help/Contact
 *
 * WhatsApp shows featured carousels; “See all online” opens the real
 * Shopify collection/page with UTMs (tracked via /l/{code} on clone).
 */

import type {
  CollectInputNodeConfig,
  FlowFallbackPolicy,
  SendButtonsNodeConfig,
  SendCarouselNodeConfig,
  SendListNodeConfig,
  SendMessageNodeConfig,
} from "./types";
import { campcoShopUrl } from "@/lib/tracking/utm";

type CampcoFlowTemplate = {
  slug: string;
  name: string;
  description: string;
  icon: "MessageSquare" | "HelpCircle" | "UserPlus";
  trigger_type: "keyword" | "first_inbound_message" | "manual";
  trigger_config: Record<string, unknown>;
  fallback_policy?: Partial<FlowFallbackPolicy>;
  entry_node_id: string;
  nodes: Array<{
    node_key: string;
    node_type: string;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    config: any;
  }>;
};

type CarouselCard = SendCarouselNodeConfig["cards"][number];

const SITE = "https://campcocart.com";

function productUrl(handle: string): string {
  return campcoShopUrl(`${SITE}/products/${handle}`);
}
function collectionUrl(handle: string): string {
  return campcoShopUrl(`${SITE}/collections/${handle}`);
}
function pageUrl(path: string): string {
  return campcoShopUrl(`${SITE}${path.startsWith("/") ? path : `/${path}`}`);
}

function card(
  handle: string,
  body: string,
  imageUrl: string,
  buttonLabel = "Buy now",
): CarouselCard {
  return {
    image_url: imageUrl,
    body,
    button_label: buttonLabel,
    button_url: productUrl(handle),
  };
}

function collectionCard(
  collectionHandle: string,
  title: string,
  imageUrl: string,
): CarouselCard {
  return {
    image_url: imageUrl,
    body: `${title}\nFull range on campcocart.com`,
    button_label: "See all online",
    button_url: collectionUrl(collectionHandle),
  };
}

const IMG = {
  funtan:
    "https://cdn.shopify.com/s/files/1/0767/3220/3234/files/FUNTAN4.png?v=1786543315",
  milkMarvel:
    "https://cdn.shopify.com/s/files/1/0767/3220/3234/files/MILK_MARVEL_2.png?v=1786537972",
  dieter:
    "https://cdn.shopify.com/s/files/1/0767/3220/3234/files/ditier.png?v=1786540741",
  krunch:
    "https://cdn.shopify.com/s/files/1/0767/3220/3234/files/KRUNCH_3.jpg?v=1786544601",
  darkChocomass:
    "https://cdn.shopify.com/s/files/1/0767/3220/3234/files/darkchocomass.png?v=1756788712",
  milkChocomass:
    "https://cdn.shopify.com/s/files/1/0767/3220/3234/files/milkchocomass.png?v=1756788712",
  whiteChocomass:
    "https://cdn.shopify.com/s/files/1/0767/3220/3234/files/whitechocomass.png?v=1756788712",
  crumbs:
    "https://cdn.shopify.com/s/files/1/0767/3220/3234/files/Campcowebsitemockupscreen_1000x1000px_2.png?v=1759299064",
  megabite:
    "https://cdn.shopify.com/s/files/1/0767/3220/3234/files/chocolate.png?v=1785322667",
  bar13:
    "https://cdn.shopify.com/s/files/1/0767/3220/3234/files/724ce30c-42f9-4d5a-96ed-5994c9cad476.jpg?v=1785326196",
  delights:
    "https://cdn.shopify.com/s/files/1/0767/3220/3234/files/Campcowebsitemockupscreen_1000x1000px_14.png?v=1759488952",
  winner:
    "https://cdn.shopify.com/s/files/1/0767/3220/3234/files/Gemini_Generated_Image_o197ato197ato197_920cf96b-dcf2-44f5-afda-42402d40cf13.png?v=1785495904",
  bitesGift:
    "https://cdn.shopify.com/s/files/1/0767/3220/3234/files/Campconewwebsiteimages_5_9ef645fb-2d33-45fa-82d3-1b20b7f51f31.png?v=1761805167",
  bitesOrange:
    "https://cdn.shopify.com/s/files/1/0767/3220/3234/files/Campconewwebsiteimages_6_e3b7bac2-6215-40df-bc52-a46fe73ccba3.png?v=1761805834",
  calpa:
    "https://cdn.shopify.com/s/files/1/0767/3220/3234/files/Campconewwebsiteimages_5.png?v=1758711280",
  creamBar:
    "https://cdn.shopify.com/s/files/1/0767/3220/3234/files/cream_1.jpg?v=1785994784",
  kalaSona:
    "https://cdn.shopify.com/s/files/1/0767/3220/3234/files/KalaSona_6045e872-bd20-4c59-8258-a6bb2a582b95.png?v=1758619310",
  eclairs:
    "https://cdn.shopify.com/s/files/1/0767/3220/3234/files/orangeeclairs.png?v=1756788712",
  saugandh:
    "https://cdn.shopify.com/s/files/1/0767/3220/3234/files/Campconewwebsiteimages_4.png?v=1758619301",
  melto:
    "https://cdn.shopify.com/s/files/1/0767/3220/3234/files/MELTO_5.png?v=1785931897",
  turbo:
    "https://cdn.shopify.com/s/files/1/0767/3220/3234/files/TURBO_d6628089-4d32-46f4-bbd6-3806232c067d.png?v=1786092388",
  krunchos:
    "https://cdn.shopify.com/s/files/1/0767/3220/3234/files/krunchose_4.png?v=1785999687",
  dairyDream:
    "https://cdn.shopify.com/s/files/1/0767/3220/3234/files/DAIRY_DREAM_7.png?v=1786018169",
  krust:
    "https://cdn.shopify.com/s/files/1/0767/3220/3234/files/KRUST.jpg?v=1785488159",
  dark55:
    "https://cdn.shopify.com/s/files/1/0767/3220/3234/files/CAMPCODarkChocolate55_Cocoa-150g.jpg?v=1786434426",
  fruitNut:
    "https://cdn.shopify.com/s/files/1/0767/3220/3234/files/CAMPCODarkChocolateFruit_n_Nut-150g.jpg?v=1786433049",
} as const;

const OIL_CARDS: CarouselCard[] = [
  card("campco-calpa", "CAMPCO Calpa\nOil | ₹218", IMG.calpa),
  collectionCard("oil", "Oil", IMG.calpa),
];

const SPICE_CARDS: CarouselCard[] = [
  card("kala-sona", "Kala Sona\nSpice | ₹45", IMG.kalaSona),
  collectionCard("spice", "Spices", IMG.kalaSona),
];

const BAKING_CARDS: CarouselCard[] = [
  card(
    "campco-fine-dark-compound-slab",
    "CAMPCO Dark Chocomass\n₹185",
    IMG.darkChocomass,
  ),
  card("campco-milk-chocomass", "CAMPCO Milk Chocomass\n₹195", IMG.milkChocomass),
  card(
    "campco-white-chocomass",
    "CAMPCO White Chocomass\n₹205",
    IMG.whiteChocomass,
  ),
  collectionCard("cooking-choclate", "Baking", IMG.darkChocomass),
];

const PREMIUM_CARDS: CarouselCard[] = [
  card("campco-funtan-dark-chocolate", "CAMPCO Funtan Dark\n50 g | ₹80", IMG.funtan),
  card("campco-milk-marvel", "CAMPCO Milk Marvel\n50 g | ₹80", IMG.milkMarvel),
  card(
    "campco-dieter-sugar-free-dark-chocolate-copy",
    "CAMPCO Dieter Sugar-Free\n50 g | ₹80",
    IMG.dieter,
  ),
  card("campco-krunch-copy", "CAMPCO Krunch\n50 g | ₹80", IMG.krunch),
  collectionCard("premium-chocolate", "Premium Chocolates", IMG.funtan),
];

const TREATS_CARDS: CarouselCard[] = [
  card("campco-crumbs-22g-12-pieces", "CAMPCO Crumbs\n20g × 12 | ₹120", IMG.crumbs),
  card(
    "campco-megabite-strawberry-21g-24-1-free-copy",
    "CAMPCO MegaBite Strawberry\n21g × 24+1 | ₹240",
    IMG.megabite,
  ),
  card(
    "campco-bar-14-gms-22-pieces-copy",
    "CAMPCO Bar 13 g\n44+1 | ₹220",
    IMG.bar13,
  ),
  card("campcocream", "CAMPCO Cream Bar\n17g × 30+1 | ₹300", IMG.creamBar),
  card("campco-melto-17g", "CAMPCO Melto\n17g × 30+1 | ₹300", IMG.melto),
  card("campco-turbo", "CAMPCO Turbo\n21g × 24+1 | ₹240", IMG.turbo),
  card("campco-krunchos", "CAMPCO Krunchos\n17g × 30+1 | ₹300", IMG.krunchos),
  card("krust", "CAMPCO Krust\n12g × 44+1 | ₹220", IMG.krust),
  card(
    "campco-dairy-dream",
    "CAMPCO Dairy Dream\n33g × 12 | ₹240",
    IMG.dairyDream,
  ),
  collectionCard("choco-treats", "Choco Treats", IMG.creamBar),
];

const DARK_CARDS: CarouselCard[] = [
  card(
    "campco-dark-chocolate-55-cocoa-150g",
    "Dark Chocolate 55% Cocoa\n150 g | ₹225",
    IMG.dark55,
  ),
  card(
    "campco-dark-chocolate-fruit-n-nut-150g",
    "Dark Fruit 'n' Nut\n150 g | ₹250",
    IMG.fruitNut,
  ),
  card("campco-funtan-dark-chocolate", "CAMPCO Funtan Dark\n50 g | ₹80", IMG.funtan),
  card(
    "campco-dieter-sugar-free-dark-chocolate-copy",
    "CAMPCO Dieter Sugar-Free\n50 g | ₹80",
    IMG.dieter,
  ),
  collectionCard("dark-chocolate", "Dark Chocolate", IMG.dark55),
];

const GIFT_CARDS: CarouselCard[] = [
  card("campco-bites-gift-box", "CAMPCO Bites Gift Box\n₹89", IMG.bitesGift),
  card(
    "campco-bites-gift-box-orange-edition",
    "CAMPCO Bites — Orange\n₹89",
    IMG.bitesOrange,
  ),
  card(
    "campco-choco-delights-gift-box-copy",
    "CAMPCO Delights Gift Box\n₹100",
    IMG.delights,
  ),
  collectionCard("gift-box", "Gift Boxes", IMG.bitesGift),
];

const DRINKING_CARDS: CarouselCard[] = [
  card(
    "campco-winner-cocoa-beverage-mix-copy",
    "CAMPCO Winner Cocoa Mix\n400 g | ₹180",
    IMG.winner,
  ),
  collectionCard("drinking-choclate", "Drinking Chocolate", IMG.winner),
];

const ECLAIRS_CARDS: CarouselCard[] = [
  card("campo-orange-eclairs", "Campo Orange Eclairs\n₹150", IMG.eclairs),
  collectionCard("eclairs", "Eclairs", IMG.eclairs),
];

const MOUTH_CARDS: CarouselCard[] = [
  card(
    "campco-saugandhi-cashew-rich-arecanut-mouth-freshener",
    "CAMPCO Saugandh Mouth Freshener\n₹89",
    IMG.saugandh,
  ),
  collectionCard(
    "saugandh-mouth-freshener-80gms",
    "Mouth Freshener",
    IMG.saugandh,
  ),
];

const BESTSELLER_CARDS: CarouselCard[] = [
  card(
    "campco-dieter-sugar-free-dark-chocolate-copy",
    "CAMPCO Dieter Sugar-Free\n50 g | ₹80",
    IMG.dieter,
  ),
  card(
    "campco-winner-cocoa-beverage-mix-copy",
    "CAMPCO Winner Cocoa Mix\n400 g | ₹180",
    IMG.winner,
  ),
  card("campco-funtan-dark-chocolate", "CAMPCO Funtan Dark\n50 g | ₹80", IMG.funtan),
  card("campco-milk-marvel", "CAMPCO Milk Marvel\n50 g | ₹80", IMG.milkMarvel),
  card("campco-krunch-copy", "CAMPCO Krunch\n50 g | ₹80", IMG.krunch),
  collectionCard("best-sellers", "Best Sellers", IMG.funtan),
];

function list(
  node_key: string,
  text: string,
  button_label: string,
  sectionTitle: string,
  rows: Array<{
    reply_id: string;
    title: string;
    description?: string;
    next_node_key: string;
  }>,
): CampcoFlowTemplate["nodes"][number] {
  return {
    node_key,
    node_type: "send_list",
    config: {
      text,
      button_label,
      sections: [{ title: sectionTitle, rows }],
    } as SendListNodeConfig,
  };
}

function carousel(
  node_key: string,
  text: string,
  cards: CarouselCard[],
  next_node_key: string,
): CampcoFlowTemplate["nodes"][number] {
  return {
    node_key,
    node_type: "send_carousel",
    config: { text, cards, next_node_key } as SendCarouselNodeConfig,
  };
}

function buttons(
  node_key: string,
  text: string,
  opts: Array<{ reply_id: string; title: string; next_node_key: string }>,
): CampcoFlowTemplate["nodes"][number] {
  return {
    node_key,
    node_type: "send_buttons",
    config: { text, buttons: opts } as SendButtonsNodeConfig,
  };
}

function seeAll(
  node_key: string,
  label: string,
  destUrl: string,
  imageUrl: string,
): CampcoFlowTemplate["nodes"][number] {
  return {
    node_key,
    node_type: "send_message",
    config: {
      text: `Open *${label}* on CAMPCO Cart — the full website range.`,
      image_url: imageUrl,
      buy_url: destUrl,
    } as SendMessageNodeConfig,
  };
}

/** After a shelf: website CTA + back home (like staying on the store). */
function afterShelf(
  node_key: string,
  seeAllKey: string,
  backKey: string,
  backTitle: string,
): CampcoFlowTemplate["nodes"][number] {
  return buttons(
    node_key,
    "Featured picks only — the full shelf is on the website.",
    [
      {
        reply_id: "see_web",
        title: "See all online",
        next_node_key: seeAllKey,
      },
      {
        reply_id: "back_nav",
        title: backTitle,
        next_node_key: backKey,
      },
      {
        reply_id: "home",
        title: "Home",
        next_node_key: "home",
      },
    ],
  );
}

function shelf(opts: {
  picksKey: string;
  picksText: string;
  cards: CarouselCard[];
  afterKey: string;
  seeAllKey: string;
  seeAllLabel: string;
  seeAllUrl: string;
  seeAllImage: string;
  backKey: string;
  backTitle: string;
}): CampcoFlowTemplate["nodes"] {
  return [
    carousel(opts.picksKey, opts.picksText, opts.cards, opts.afterKey),
    afterShelf(opts.afterKey, opts.seeAllKey, opts.backKey, opts.backTitle),
    seeAll(
      opts.seeAllKey,
      opts.seeAllLabel,
      opts.seeAllUrl,
      opts.seeAllImage,
    ),
  ];
}

export const CAMPCO_SHOP: CampcoFlowTemplate = {
  slug: "campco_shop",
  name: "CAMPCO Cart shop",
  description:
    "Website-shaped CAMPCO WhatsApp shop: Home = Oil, Spices, Baking, Chocolates, Best Sellers, Industrial, full store — shelves + See all online, and Track order via live Shopify lookup.",
  icon: "MessageSquare",
  trigger_type: "keyword",
  trigger_config: {
    keywords: ["hi", "hai", "hello", "campco"],
    match_type: "exact",
  },
  fallback_policy: { on_unknown_reply: "ignore" },
  entry_node_id: "start",
  nodes: [
    {
      node_key: "start",
      node_type: "start",
      config: { next_node_key: "campco_welcome" },
    },
    buttons("campco_welcome", "Hi! Welcome to *CAMPCO* 🍫 How can we help you today?", [
      { reply_id: "campco_our_products", title: "Our Products", next_node_key: "home" },
      { reply_id: "campco_chat_team", title: "Chat with our team", next_node_key: "campco_chat_ack" },
    ]),
    {
      node_key: "campco_chat_ack",
      node_type: "send_message",
      config: {
        text: "Sure! Please type your question here and our team will get back to you.",
        next_node_key: "campco_chat_handoff",
      },
    },
    {
      node_key: "campco_chat_handoff",
      node_type: "handoff",
      config: { note: "Customer selected Chat with our team from the CAMPCO welcome." },
    },

    // ── HOME (campcocart.com landing) ─────────────────────────
    list(
      "home",
      "Browse our products below 🍫\n\nShop the same way as on campcocart.com — pick a department, preview products here, or open the full website anytime.\n\n*Free delivery on orders above ₹200.*",
      "Open menu",
      "CAMPCO Cart",
      [
        {
          reply_id: "nav_oil",
          title: "Oil",
          description: "Calpa & cooking oils",
          next_node_key: "oil_picks",
        },
        {
          reply_id: "nav_spice",
          title: "Spices",
          description: "Kala Sona & more",
          next_node_key: "spice_picks",
        },
        {
          reply_id: "nav_baking",
          title: "Baking",
          description: "Cooking chocolates",
          next_node_key: "baking_picks",
        },
        {
          reply_id: "nav_choco",
          title: "Chocolates",
          description: "Premium, treats, gifts…",
          next_node_key: "chocolates_menu",
        },
        {
          reply_id: "nav_best",
          title: "Best Sellers",
          description: "Customer favourites",
          next_node_key: "bestsellers_picks",
        },
        {
          reply_id: "nav_mouth",
          title: "Mouth Freshener",
          description: "Saugandh",
          next_node_key: "mouth_picks",
        },
        {
          reply_id: "nav_industrial",
          title: "Industrial Products",
          description: "Trade / bulk",
          next_node_key: "see_industrial",
        },
        {
          reply_id: "nav_website",
          title: "Open full website",
          description: "campcocart.com — all products",
          next_node_key: "see_store",
        },
        {
          reply_id: "nav_track",
          title: "Track my order",
          description: "Live status from Shopify",
          next_node_key: "ask_order",
        },
      ],
    ),

    // ── CHOCOLATES (site → Chocolates dropdown) ───────────────
    list(
      "chocolates_menu",
      "*Chocolates*\n\nSame chocolate sections as on the website. Pick a type:",
      "Chocolate types",
      "Chocolates",
      [
        {
          reply_id: "ch_premium",
          title: "Premium Chocolates",
          next_node_key: "premium_picks",
        },
        {
          reply_id: "ch_treats",
          title: "Choco Treats",
          next_node_key: "treats_picks",
        },
        {
          reply_id: "ch_dark",
          title: "Dark Chocolate",
          next_node_key: "dark_picks",
        },
        {
          reply_id: "ch_gifts",
          title: "Gift Boxes",
          next_node_key: "gift_picks",
        },
        {
          reply_id: "ch_drink",
          title: "Drinking Chocolate",
          next_node_key: "drinking_picks",
        },
        {
          reply_id: "ch_eclairs",
          title: "Eclairs",
          next_node_key: "eclairs_picks",
        },
        {
          reply_id: "ch_all",
          title: "All chocolates online",
          description: "Full chocolates collection",
          next_node_key: "see_chocolates",
        },
        {
          reply_id: "ch_home",
          title: "← Home",
          next_node_key: "home",
        },
      ],
    ),

    // ── Department shelves ────────────────────────────────────
    ...shelf({
      picksKey: "oil_picks",
      picksText:
        "*Oil*\n\nFeatured from CAMPCO Cart. Swipe to buy, or open the full Oil section online:",
      cards: OIL_CARDS,
      afterKey: "after_oil",
      seeAllKey: "see_oil",
      seeAllLabel: "Oil",
      seeAllUrl: collectionUrl("oil"),
      seeAllImage: IMG.calpa,
      backKey: "home",
      backTitle: "Home",
    }),

    ...shelf({
      picksKey: "spice_picks",
      picksText:
        "*Spices*\n\nFeatured from CAMPCO Cart. Swipe to buy, or open Spices online:",
      cards: SPICE_CARDS,
      afterKey: "after_spice",
      seeAllKey: "see_spice",
      seeAllLabel: "Spices",
      seeAllUrl: collectionUrl("spice"),
      seeAllImage: IMG.kalaSona,
      backKey: "home",
      backTitle: "Home",
    }),

    ...shelf({
      picksKey: "baking_picks",
      picksText:
        "*Baking*\n\nCooking chocolates for melting & recipes — same as Baking on the website:",
      cards: BAKING_CARDS,
      afterKey: "after_baking",
      seeAllKey: "see_baking",
      seeAllLabel: "Baking / Cooking Chocolates",
      seeAllUrl: collectionUrl("cooking-choclate"),
      seeAllImage: IMG.darkChocomass,
      backKey: "home",
      backTitle: "Home",
    }),

    ...shelf({
      picksKey: "bestsellers_picks",
      picksText: "*Best Sellers*\n\nWhat customers love on CAMPCO Cart:",
      cards: BESTSELLER_CARDS,
      afterKey: "after_bestsellers",
      seeAllKey: "see_bestsellers",
      seeAllLabel: "Best Sellers",
      seeAllUrl: collectionUrl("best-sellers"),
      seeAllImage: IMG.funtan,
      backKey: "home",
      backTitle: "Home",
    }),

    ...shelf({
      picksKey: "mouth_picks",
      picksText: "*Mouth Freshener*\n\nFeatured products:",
      cards: MOUTH_CARDS,
      afterKey: "after_mouth",
      seeAllKey: "see_mouth",
      seeAllLabel: "Mouth Freshener",
      seeAllUrl: collectionUrl("saugandh-mouth-freshener-80gms"),
      seeAllImage: IMG.saugandh,
      backKey: "home",
      backTitle: "Home",
    }),

    ...shelf({
      picksKey: "premium_picks",
      picksText: "*Premium Chocolates*\n\nSwipe to preview, then Buy now:",
      cards: PREMIUM_CARDS,
      afterKey: "after_premium",
      seeAllKey: "see_premium",
      seeAllLabel: "Premium Chocolates",
      seeAllUrl: collectionUrl("premium-chocolate"),
      seeAllImage: IMG.funtan,
      backKey: "chocolates_menu",
      backTitle: "Chocolates",
    }),

    ...shelf({
      picksKey: "treats_picks",
      picksText: "*Choco Treats*\n\nEveryday packs & snacks:",
      cards: TREATS_CARDS,
      afterKey: "after_treats",
      seeAllKey: "see_treats",
      seeAllLabel: "Choco Treats",
      seeAllUrl: collectionUrl("choco-treats"),
      seeAllImage: IMG.creamBar,
      backKey: "chocolates_menu",
      backTitle: "Chocolates",
    }),

    ...shelf({
      picksKey: "dark_picks",
      picksText: "*Dark Chocolate*\n\nFeatured dark range:",
      cards: DARK_CARDS,
      afterKey: "after_dark",
      seeAllKey: "see_dark",
      seeAllLabel: "Dark Chocolate",
      seeAllUrl: collectionUrl("dark-chocolate"),
      seeAllImage: IMG.dark55,
      backKey: "chocolates_menu",
      backTitle: "Chocolates",
    }),

    ...shelf({
      picksKey: "gift_picks",
      picksText: "*Gift Boxes*\n\nReady to gift:",
      cards: GIFT_CARDS,
      afterKey: "after_gifts",
      seeAllKey: "see_gifts",
      seeAllLabel: "Gift Boxes",
      seeAllUrl: collectionUrl("gift-box"),
      seeAllImage: IMG.bitesGift,
      backKey: "chocolates_menu",
      backTitle: "Chocolates",
    }),

    ...shelf({
      picksKey: "drinking_picks",
      picksText: "*Drinking Chocolate*\n\nFeatured:",
      cards: DRINKING_CARDS,
      afterKey: "after_drinking",
      seeAllKey: "see_drinking",
      seeAllLabel: "Drinking Chocolate",
      seeAllUrl: collectionUrl("drinking-choclate"),
      seeAllImage: IMG.winner,
      backKey: "chocolates_menu",
      backTitle: "Chocolates",
    }),

    ...shelf({
      picksKey: "eclairs_picks",
      picksText: "*Eclairs*\n\nFeatured:",
      cards: ECLAIRS_CARDS,
      afterKey: "after_eclairs",
      seeAllKey: "see_eclairs",
      seeAllLabel: "Eclairs",
      seeAllUrl: collectionUrl("eclairs"),
      seeAllImage: IMG.eclairs,
      backKey: "chocolates_menu",
      backTitle: "Chocolates",
    }),

    seeAll(
      "see_chocolates",
      "Chocolates",
      collectionUrl("chocolates"),
      IMG.funtan,
    ),
    {
      node_key: "see_store",
      node_type: "send_message",
      config: { text: `Open the full CAMPCO website here: ${SITE}` },
    },
    seeAll(
      "see_industrial",
      "Industrial Products",
      pageUrl("/pages/industrial-products"),
      IMG.darkChocomass,
    ),

    // ── TRACK ORDER (live Shopify lookup) ─────────────────────
    {
      node_key: "ask_order",
      node_type: "collect_input",
      config: {
        prompt_text:
          "Track your CAMPCO order.\n\nPlease send your *Order Number* from the confirmation email/SMS.\n\nExample: *#1234*\n\nIf it has shipped, I will send a *Track it here* link — tap to copy the tracking number, then open the courier page.",
        var_key: "order_id",
        next_node_key: "order_status",
      } as CollectInputNodeConfig,
    },
    {
      node_key: "order_status",
      node_type: "send_message",
      config: {
        text: "Looking up your order…",
        shopify_order_status_from_var: "order_id",
        next_node_key: "order_next",
      } as SendMessageNodeConfig,
    },
    buttons("order_next", "Anything else?", [
      {
        reply_id: "order_again",
        title: "Track another",
        next_node_key: "ask_order",
      },
      {
        reply_id: "order_home",
        title: "Home",
        next_node_key: "home",
      },
    ]),
  ],
};
