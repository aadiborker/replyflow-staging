import type { Metadata } from "next";
import { Space_Grotesk } from "next/font/google";

import { LandingExperience } from "@/components/landing/landing-experience";
import { StructuredData } from "@/components/landing/structured-data";
import { SITE_KEYWORDS } from "@/lib/site";

/**
 * `/` — ReplyFlow landing: one continuous world ("From noise to
 * reply"). All interactivity lives in the landing components; this
 * entry stays a server component so the headline and CTAs render in
 * the initial HTML (no waiting on WebGL or hydration for LCP).
 */

const display = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
});

// The root layout marks all pages noindex by default; the landing and
// privacy pages are the public face and opt back in.
export const metadata: Metadata = {
  title: "ReplyFlow — WhatsApp CRM for conversations, pipelines, and automations",
  description:
    "One shared WhatsApp inbox for your team, with contacts, deal pipelines, broadcasts, and no-code automations. ReplyFlow turns noisy chats into clear replies.",
  keywords: [...SITE_KEYWORDS],
  alternates: {
    canonical: "/",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  openGraph: {
    type: "website",
    url: "/",
    siteName: "ReplyFlow",
    title: "ReplyFlow — WhatsApp CRM for conversations, pipelines, and automations",
    description:
      "One shared WhatsApp inbox for your team, with contacts, deal pipelines, broadcasts, and no-code automations.",
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    title: "ReplyFlow — WhatsApp CRM for conversations, pipelines, and automations",
    description:
      "One shared WhatsApp inbox for your team — chats, deals, and broadcasts in one calm place.",
  },
};

export default function LandingPage() {
  return (
    <div className={`${display.variable} min-h-dvh`}>
      <StructuredData />
      <LandingExperience />
    </div>
  );
}
