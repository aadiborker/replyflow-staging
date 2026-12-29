import type { MetadataRoute } from "next";

import { siteUrl } from "@/lib/site";

/**
 * Only the landing + privacy are public. Everything else (dashboard,
 * inbox, API, auth) is blocked from crawling — those routes are
 * noindex anyway, so disallowing them keeps crawlers out cleanly.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/privacy"],
        disallow: [
          "/api/",
          "/dashboard",
          "/inbox",
          "/contacts",
          "/pipelines",
          "/broadcasts",
          "/automations",
          "/settings",
          "/reports",
          "/templates",
          "/flows",
          "/join/",
          "/login",
          "/signup",
          "/forgot-password",
        ],
      },
    ],
    sitemap: siteUrl("/sitemap.xml"),
    host: siteUrl("/"),
  };
}
