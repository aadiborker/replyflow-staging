import type { MetadataRoute } from "next";

import { siteUrl } from "@/lib/site";

/**
 * Public, indexable routes only. App/auth pages are noindex (root
 * layout default) and deliberately absent here.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    {
      url: siteUrl("/"),
      lastModified: new Date(),
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: siteUrl("/privacy"),
      lastModified: new Date("2026-08-18"),
      changeFrequency: "yearly",
      priority: 0.3,
    },
  ];
}
