/**
 * Central site identity for metadata, sitemap, robots, and OG images.
 *
 * NEXT_PUBLIC_SITE_URL (already documented in .env.local.example) is
 * the canonical deployment URL. It falls back to the ReplyFlow product
 * URL so self-hosters get correct absolute URLs in metadata without
 * extra configuration; deployments on other hosts should set the env.
 */
export const SITE_NAME = "ReplyFlow";
export const OPERATOR_NAME = "The Web People";
export const OPERATOR_URL = "https://thewebpeople.co";

const rawSiteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://replyflow.thewebpeople.co";

export const SITE_URL = rawSiteUrl.replace(/\/+$/, "");

/** Absolute URL helper for metadata/sitemap entries. */
export function siteUrl(path = "/"): string {
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

export const SITE_DESCRIPTION =
  "One shared WhatsApp inbox for your team, with contacts, deal pipelines, broadcasts, and no-code automations. ReplyFlow turns noisy chats into clear replies.";

export const SITE_KEYWORDS = [
  "WhatsApp CRM",
  "WhatsApp shared inbox",
  "WhatsApp team inbox",
  "WhatsApp pipelines",
  "WhatsApp broadcasts",
  "WhatsApp message templates",
  "WhatsApp automations",
  "WhatsApp Business Platform",
  "customer conversations",
  "sales pipeline",
  "no-code automations",
  "AI reply assistant",
];
