/**
 * DKR Trading WhatsApp shop — mirrors the Odoo store
 * (https://dkr-trading1.odoo.com/shop). Odoo has no /shop/category/*
 * pages; “Explore more” uses the same search filters the website uses.
 *
 *   Welcome → Product category | Explore
 *     → Category → 3 product images → Explore more (category search)
 *     → Explore → full Odoo shop → Thank you
 *
 * Keyword: DKR only (whole-word).
 */

import type {
  SendButtonsNodeConfig,
  SendCarouselNodeConfig,
  SendListNodeConfig,
  SendMessageNodeConfig,
} from "./types";
import { withUtmParams } from "@/lib/tracking/utm";

type DkrFlowTemplate = {
  slug: string;
  name: string;
  description: string;
  icon: "MessageSquare" | "HelpCircle" | "UserPlus";
  trigger_type: "keyword" | "first_inbound_message" | "manual";
  trigger_config: Record<string, unknown>;
  entry_node_id: string;
  nodes: Array<{
    node_key: string;
    node_type: string;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    config: any;
  }>;
};

type CarouselCard = SendCarouselNodeConfig["cards"][number];

const SITE = "https://dkr-trading1.odoo.com";

/** Path or path+query on the Odoo site (e.g. `/shop?search=Hotel+Locks`). */
function shopUrl(path = "/shop"): string {
  const raw = `${SITE}${path.startsWith("/") ? path : `/${path}`}`;
  const content =
    path
      .replace(/^\//, "")
      .replace(/[/?&=+]/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_|_$/g, "") || "shop";
  return withUtmParams(raw, {
    utm_source: "whatsapp",
    utm_medium: "message",
    utm_campaign: "dkr_shop",
    utm_content: content.slice(0, 80),
  });
}

function productUrl(slug: string): string {
  return shopUrl(`/shop/${slug}`);
}

function productImage(productId: number): string {
  return `${SITE}/web/image/product.product/${productId}/image_1024`;
}

/** Category shelf → Odoo search (shop has no public category URLs). */
function categorySearchUrl(query: string): string {
  return shopUrl(`/shop?search=${encodeURIComponent(query)}`);
}

function card(
  slug: string,
  body: string,
  productId: number,
  buttonLabel = "View product",
): CarouselCard {
  return {
    image_url: productImage(productId),
    body,
    button_label: buttonLabel,
    button_url: productUrl(slug),
  };
}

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
): DkrFlowTemplate["nodes"][number] {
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
): DkrFlowTemplate["nodes"][number] {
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
): DkrFlowTemplate["nodes"][number] {
  return {
    node_key,
    node_type: "send_buttons",
    config: { text, buttons: opts } as SendButtonsNodeConfig,
  };
}

function message(
  node_key: string,
  text: string,
  next_node_key: string,
  extras?: { image_url?: string; buy_url?: string },
): DkrFlowTemplate["nodes"][number] {
  return {
    node_key,
    node_type: "send_message",
    config: {
      text,
      next_node_key,
      ...extras,
    } as SendMessageNodeConfig,
  };
}

/** 4th carousel card — opens that category’s Odoo search (swipe after products). */
function exploreMoreCard(label: string, exploreSearch: string): CarouselCard {
  return {
    image_url: `${SITE}/web/image/website/1/logo`,
    body: `Explore more\n${label}`,
    button_label: "Explore more",
    button_url: categorySearchUrl(exploreSearch),
  };
}

/** Category shelf: 3 picks + Explore more card → Categories / Thank you. */
function shelf(opts: {
  key: string;
  label: string;
  cards: CarouselCard[];
  /** Exact Odoo shop search used as this category’s product list. */
  exploreSearch: string;
}): DkrFlowTemplate["nodes"] {
  const picks = `${opts.key}_picks`;
  const after = `after_${opts.key}`;
  return [
    carousel(
      picks,
      `*${opts.label}* — 3 featured picks. Swipe to the last card for Explore more on our website.`,
      [...opts.cards, exploreMoreCard(opts.label, opts.exploreSearch)],
      after,
    ),
    // Sent after the carousel (engine auto-advances from send_carousel).
    buttons(after, `Want to see more *${opts.label}* on our Odoo shop?`, [
      {
        reply_id: "back_cats",
        title: "Categories",
        next_node_key: "categories",
      },
      {
        reply_id: "thanks",
        title: "Thank you",
        next_node_key: "thanks",
      },
    ]),
  ];
}

/**
 * Categories + 3 featured cards pulled from https://dkr-trading1.odoo.com/shop.
 * Hotel Locks uses real Guest Room Lock variants (D102 / 8105 / 8088), not
 * cards/encoder. Accessories live under Hotel Accessories.
 */
const CATEGORIES = [
  {
    reply_id: "locks_handles",
    title: "Locks & Handles",
    description: "Cylinders, handles, rimlocks",
    key: "locks",
    label: "Locks & Handles",
    exploreSearch: "Handle",
    cards: [
      card(
        "mortise-door-handle-premium-6",
        "Mortise Door Handle Premium\nYale · Antique Brass / Brass",
        743,
      ),
      card(
        "door-handle-gema-nano-42",
        "Door Handle Gema Nano",
        2789,
      ),
      card(
        "stainless-steel-mortice-handle-30",
        "Stainless Steel Mortice Handle",
        2480,
      ),
    ],
  },
  {
    reply_id: "hotel_locks",
    title: "Hotel Locks",
    description: "Guest room lock models",
    key: "hotel",
    label: "Hotel Locks",
    exploreSearch: "Hotel Locks",
    cards: [
      // Same template product; images are Guest Room Lock variants from Odoo.
      card("hotel-locks-10", "Hotel Lock\nD102 series", 2443),
      card("hotel-locks-10", "Hotel Lock\n8105 series", 2444),
      card("hotel-locks-10", "Hotel Lock\n8088 series", 2445),
    ],
  },
  {
    reply_id: "digital_locks",
    title: "Digital Locks",
    description: "Yale digital & keyless",
    key: "digital",
    label: "Digital Locks",
    exploreSearch: "Digital",
    cards: [
      card("yale-digital-36", "Yale Digital\nZuri BL", 2514),
      card("yale-digital-36", "Yale Digital\nKyra Pro BL", 2515),
      card(
        "cylindrical-locks-34",
        "Cylindrical Locks\nKeyless",
        2787,
      ),
    ],
  },
  {
    reply_id: "door_hardware",
    title: "Door Hardware",
    description: "Closures, magnets, bolts",
    key: "hardware",
    label: "Door Hardware",
    exploreSearch: "Door",
    cards: [
      card("door-closures-8", "Door Closures\nDCR 502", 2490),
      card("door-magnet-40", "Door Magnet\nSilver · Yale", 2781),
      card(
        "tower-bolts-11",
        "Tower Bolts\nBrass / Antique Brass · 4\"",
        2419,
      ),
    ],
  },
  {
    reply_id: "hotel_accessories",
    title: "Hotel Accessories",
    description: "Cards, encoders, panels",
    key: "accessories",
    label: "Hotel Accessories",
    exploreSearch: "Hotel",
    cards: [
      card(
        "hotel-locks-mifare-cards-13",
        "MIFARE Cards\nYale",
        2513,
      ),
      card(
        "hotel-locks-encoder-12",
        "Hotel Locks Encoder\nTrezonix",
        2449,
      ),
      card("hotel-room-status-panel-38", "Hotel Room Status Panel", 2776),
    ],
  },
  {
    reply_id: "systems_spares",
    title: "Systems & Spares",
    description: "Elevator, software, batteries",
    key: "systems",
    label: "Systems & Spares",
    exploreSearch: "Elevator",
    cards: [
      card("elevator-control-system-28", "Elevator Control System", 2479),
      card("software-23", "Software", 2463),
      card("batteries-22", "Batteries", 2462),
    ],
  },
] as const;

export const DKR_SHOP: DkrFlowTemplate = {
  slug: "dkr_shop",
  name: "DKR Trading shop",
  description:
    "DKR Odoo shop on WhatsApp: welcome → product categories with 3 image picks each, Explore more opens that category’s Odoo search → thank you. Starts on keyword DKR.",
  icon: "MessageSquare",
  trigger_type: "keyword",
  trigger_config: {
    keywords: ["DKR"],
    match_type: "word",
  },
  entry_node_id: "start",
  nodes: [
    {
      node_key: "start",
      node_type: "start",
      config: { next_node_key: "welcome" },
    },

    buttons(
      "welcome",
      "Welcome to *DKR Trading* 🔐\n\nHardware & hotel locking solutions — browse a category here, or open the full Odoo shop anytime.",
      [
        {
          reply_id: "product_category",
          title: "Product category",
          next_node_key: "categories",
        },
        {
          reply_id: "explore",
          title: "Explore",
          next_node_key: "explore_shop",
        },
      ],
    ),

    list(
      "categories",
      "Select a product category:",
      "Categories",
      "DKR",
      CATEGORIES.map((c) => ({
        reply_id: c.reply_id,
        title: c.title,
        description: c.description,
        next_node_key: `${c.key}_picks`,
      })),
    ),

    ...CATEGORIES.flatMap((c) =>
      shelf({
        key: c.key,
        label: c.label,
        cards: [...c.cards],
        exploreSearch: c.exploreSearch,
      }),
    ),

    message(
      "explore_shop",
      "Explore the full *DKR Trading* shop — hotel locks, digital locks, handles, closures & more.",
      "thanks",
      { buy_url: shopUrl("/shop") },
    ),

    message(
      "thanks",
      "Thank you for choosing *DKR Trading*! 🙏\n\nReply *DKR* anytime to browse again, or message us here if you need a quote.",
      "end",
    ),

    {
      node_key: "end",
      node_type: "end",
      config: {},
    },
  ],
};
