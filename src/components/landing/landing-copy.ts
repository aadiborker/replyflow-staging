/**
 * Landing copy — ReplyFlow.
 *
 * Content is deliberately separated from presentation. Every claim here
 * must trace back to a real product capability (docs/landing-page-brief.md
 * §1.3). No testimonials, stats, pricing, or Meta affiliation anywhere.
 */

export const LANDING = {
  brand: "ReplyFlow",
  operator: "The Web People",
  operatorUrl: "https://thewebpeople.co",

  nav: {
    links: [
      { label: "Inbox", href: "#inbox" },
      { label: "Pipelines", href: "#pipelines" },
      { label: "Broadcasts", href: "#broadcasts" },
      { label: "Automations", href: "#automations" },
    ],
    signIn: { label: "Sign in", href: "/login" },
    menuLabel: "Open menu",
    closeLabel: "Close menu",
  },

  hero: {
    eyebrow: "WhatsApp CRM",
    titleTop: "From noise",
    titleBottom: "to reply.",
    lede: "Customer chats, deals, and broadcasts — all in one place. ReplyFlow gives your team one calm home for WhatsApp work.",
    ctaPrimary: { label: "Get started", href: "/signup" },
    ctaSecondary: { label: "Sign in", href: "/login" },
    scrollHint: "Scroll to see the noise settle",
    ariaScene:
      "A dark field where scattered message signals gradually organize into clear lanes as you scroll.",
  },

  problem: {
    eyebrow: "The noise",
    title: "Work chats everywhere. Answers nowhere.",
    body: "One phone, five teammates, a hundred unanswered customers. Deals slip because the right person never saw the message.",
    fragments: [
      "Where’s my order?",
      "Can I change the delivery date?",
      "Do you have this in size M?",
      "Is the showroom open today?",
      "Invoice for last week please",
      "Hello??",
      "Does it come in black?",
      "Price for 50 units?",
    ],
  },

  chapters: [
    {
      id: "inbox",
      eyebrow: "01 — Shared inbox",
      title: "One inbox. Every chat. No guesswork.",
      body: "All your WhatsApp conversations land in a single shared inbox. Assign a chat to a teammate, set its status, and leave notes — so nobody answers the same customer twice.",
      points: [
        "Assign chats to teammates",
        "Open, pending, and done statuses",
        "Private notes on any conversation",
      ],
    },
    {
      id: "pipelines",
      eyebrow: "02 — Contacts & pipelines",
      title: "Every chat can become a deal.",
      body: "Save contacts with tags and custom fields — import them straight from a CSV. Track deals on a pipeline board, each one linked back to the chat it came from.",
      points: [
        "Contacts with tags and custom fields",
        "CSV import",
        "Deal board linked to chats",
      ],
    },
    {
      id: "broadcasts",
      eyebrow: "03 — Broadcasts & templates",
      title: "Reach many. Stay personal.",
      body: "Send approved WhatsApp templates to hundreds of customers at once, then watch delivery and reads come back. Templates are managed with Meta, right inside ReplyFlow.",
      points: [
        "Send approved templates to many people",
        "Delivery and read tracking",
        "Templates managed with Meta",
      ],
    },
    {
      id: "automations",
      eyebrow: "04 — Automations & AI",
      title: "Let the routine reply for itself.",
      body: "Build no-code workflows for inbound messages, keywords, and new contacts. Draft replies with AI using your own OpenAI or Anthropic key — auto-replies stay optional, and a human can take over any time.",
      points: [
        "No-code workflows for messages and keywords",
        "AI drafts with your own API key",
        "Auto-reply is optional — hand off to a human",
        "Add FAQs so AI answers from your content",
      ],
    },
  ] as const,

  close: {
    eyebrow: "One clear path",
    title: "The noise is gone.",
    body: "Chats assigned, deals moving, broadcasts out, automations humming. It starts with one reply.",
    ctaPrimary: { label: "Get started", href: "/signup" },
    ctaSecondary: { label: "Sign in", href: "/login" },
  },

  footer: {
    blurb:
      "ReplyFlow is a WhatsApp CRM for customer conversations, pipelines, and automations.",
    columns: [
      {
        heading: "Product",
        links: [
          { label: "Sign in", href: "/login" },
          { label: "Get started", href: "/signup" },
        ],
      },
      {
        heading: "Legal",
        links: [{ label: "Privacy", href: "/privacy" }],
      },
    ],
    operatorLine: "ReplyFlow — by The Web People",
    metaLine:
      "Works with the WhatsApp Business Platform. Not affiliated with Meta or WhatsApp.",
  },
} as const;
