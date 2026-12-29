import { OPERATOR_NAME, OPERATOR_URL, SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/site";

/**
 * JSON-LD structured data for the landing page. Claims mirror the
 * visible copy exactly — no invented capabilities, ratings, or offers
 * (no aggregateRating / offers until real ones exist).
 */
export function StructuredData() {
  const data = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SoftwareApplication",
        name: SITE_NAME,
        url: SITE_URL,
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web",
        description: SITE_DESCRIPTION,
        publisher: {
          "@type": "Organization",
          name: OPERATOR_NAME,
          url: OPERATOR_URL,
        },
      },
      {
        "@type": "WebSite",
        name: SITE_NAME,
        url: SITE_URL,
        publisher: {
          "@type": "Organization",
          name: OPERATOR_NAME,
          url: OPERATOR_URL,
        },
      },
      {
        "@type": "Organization",
        name: OPERATOR_NAME,
        url: OPERATOR_URL,
      },
    ],
  };

  return (
    <script
      type="application/ld+json"
      // Structured, non-user data built from constants — safe to embed.
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }}
    />
  );
}
