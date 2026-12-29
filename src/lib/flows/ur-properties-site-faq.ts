/**
 * UR Properties — site FAQ after template reply.
 *
 * Triggered when a customer texts after `intro_message_no_call_planned3`
 * (site/location in body param {{1}}). Shows that site's FAQ list from
 * Chatbot-UR.docx plus Other → collect free-text → team handoff.
 */

import type { FlowTemplate, FlowTemplateNode } from "./templates";
import type {
  CollectInputNodeConfig,
  ConditionNodeConfig,
  SendListNodeConfig,
  SendMessageNodeConfig,
  StartNodeConfig,
  TemplateReplyTriggerConfig,
} from "./types";

export const UR_INTRO_TEMPLATE_NAME = "intro_message_no_call_planned3";

/** Shown on Call Us and in Ask your question prompts. */
export const UR_CALL_NUMBER = "+91 63633 13690";

const ASK_QUESTION_PROMPT =
  `Please type your question and our team will get back to you. You can also call us on ${UR_CALL_NUMBER}.`;

const CALL_US_MESSAGE =
  `Please call us on *${UR_CALL_NUMBER}*. Our team will be happy to help.`;

export type UrSiteId =
  | "heights"
  | "nest"
  | "theme_park"
  | "heritage"
  | "city"
  | "village"
  | "hills";

export interface UrSiteFaqQuestion {
  /** Stable reply_id suffix (prefixed with site id in the list). */
  id: string;
  /** WhatsApp list row title (≤ 24 chars). */
  title: string;
  answer: string;
}

export interface UrSiteFaq {
  id: UrSiteId;
  /** Display name used in thank-you copy. */
  label: string;
  /** Normalized aliases matched against template body {{1}}. */
  aliases: string[];
  questions: UrSiteFaqQuestion[];
}

/** Collapse whitespace + lowercase for alias matching. */
export function normalizeSiteParam(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, " ");
}

export const UR_SITE_FAQS: UrSiteFaq[] = [
  {
    id: "heights",
    label: "Shreema Heights",
    aliases: [
      "shreema heights",
      "heights",
      "puttur heights",
      "shreema heights puttur",
    ],
    questions: [
      {
        id: "location",
        title: "Where is it located?",
        answer:
          "Shreema Heights is located opposite GL Mall in Puttur.",
      },
      {
        id: "special",
        title: "What's special?",
        answer:
          "It is described as Puttur's first 14th-floor flat.",
      },
      {
        id: "type",
        title: "Project type",
        answer:
          "It is an upcoming residential apartment project.",
      },
    ],
  },
  {
    id: "nest",
    label: "Shreema Nest",
    aliases: [
      "shreema nest",
      "nest",
      "yekkuru",
      "shreema nest mangaluru",
      "shreema nest mangalore",
    ],
    questions: [
      {
        id: "location",
        title: "Where is it located?",
        answer:
          "Shreema Nest is located in Yekkuru, Mangaluru, just a few minutes' drive from the highway.",
      },
      {
        id: "configs",
        title: "Apartment configs",
        answer:
          "Shreema Nest offers 1 BHK, 2 BHK, and 3 BHK apartments.",
      },
      {
        id: "count",
        title: "How many apartments?",
        answer:
          "The project features 24 apartments on 38 cents of land.",
      },
      {
        id: "amenities",
        title: "Main amenities",
        answer:
          "The project offers a lift with power backup, 24/7 water and electricity supply, covered car parking, and rainwater harvesting.",
      },
      {
        id: "airport",
        title: "Distance to airport",
        answer:
          "Mangaluru International Airport is approximately 14 km from Shreema Nest.",
      },
      {
        id: "vaastu",
        title: "Vaastu compliant?",
        answer:
          "Yes! The apartments are Vaastu-compliant and designed to provide ample privacy, natural sunlight, and ventilation.",
      },
    ],
  },
  {
    id: "theme_park",
    label: "Shreema Theme Park",
    aliases: [
      "shreema theme park",
      "theme park",
      "bedrala",
      "shreema theme park puttur",
    ],
    questions: [
      {
        id: "location",
        title: "Where is it located?",
        answer:
          "Shreema Theme Park is located in Bedrala, Puttur.",
      },
      {
        id: "size",
        title: "Area & plot count",
        answer:
          "The project is spread across 10.62 acres and features 100 residential plots.",
      },
      {
        id: "recreation",
        title: "Recreational facilities",
        answer:
          "The project includes a landscaped park and a Bajan Mandir for spiritual and cultural activities.",
      },
      {
        id: "infra",
        title: "Infrastructure",
        answer:
          "The layout provides wide asphalted roads, underground drainage and sewage, 24/7 water supply, streetlights, a perimeter compound wall, and electricity connections for every plot.",
      },
      {
        id: "nearby",
        title: "Nearby attractions",
        answer:
          "Nearby attractions include Balnad View Point, Beeramale Hill, Sri Mahalingeshwara Temple, Campco Chocolate Factory, Puttur Market, and Sri Laxmi Venkataramana Temple.",
      },
    ],
  },
  {
    id: "heritage",
    label: "Shreema Heritage",
    aliases: [
      "shreema heritage",
      "heritage",
      "sandeepani",
      "purusharakatte",
    ],
    questions: [
      {
        id: "why",
        title: "Why build a home here?",
        answer:
          "Shreema Heritage offers a peaceful residential environment with landscaped green spaces and dedicated temple space.",
      },
      {
        id: "plots",
        title: "How many plots?",
        answer:
          "Shreema Heritage features 69 residential plots spread across 5.40 acres.",
      },
      {
        id: "roads",
        title: "Roads & drainage",
        answer:
          "Yes! The layout features wide asphalted internal roads and an underground drainage and sewage system.",
      },
      {
        id: "utilities",
        title: "Basic utilities",
        answer:
          "Yes! The project provides 24/7 water supply, streetlights, and electricity connections to all plots.",
      },
    ],
  },
  {
    id: "city",
    label: "Shreema City",
    aliases: ["shreema city", "city", "mareel"],
    questions: [
      {
        id: "size",
        title: "How large is it?",
        answer:
          "Shreema City is spread across 8.20 acres and consists of 87 residential plots.",
      },
      {
        id: "temple",
        title: "Temple / religious zone",
        answer:
          "Yes! The project includes a dedicated temple zone along with landscaped parks and open spaces.",
      },
      {
        id: "power",
        title: "Electricity & lights",
        answer:
          "The layout has an electricity supply infrastructure with a transformer setup and streetlights.",
      },
      {
        id: "nearby",
        title: "Nearby places",
        answer:
          "Nearby attractions include Shree Panchamukhi Gayathri Ganapathi Anjaneya Temple, Puttur Club, Beeramale Hill, Sri Mahalingeshwara Temple, Campco Chocolate Factory, and Puttur Market.",
      },
      {
        id: "available",
        title: "Plots still available?",
        answer: "No, all 87 plots in Shreema City are fully sold.",
      },
      {
        id: "wall",
        title: "Boundary wall?",
        answer:
          "Yes! Shreema City has a perimeter compound wall for added security.",
      },
    ],
  },
  {
    id: "village",
    label: "Shreema Village",
    aliases: ["shreema village", "village", "mukve"],
    questions: [
      {
        id: "plots",
        title: "How many plots?",
        answer:
          "Shreema Village features 71 residential plots spread across 4.67 acres.",
      },
      {
        id: "green",
        title: "Open green spaces?",
        answer:
          "Yes! The layout includes a landscaped park and open green spaces for residents to enjoy.",
      },
      {
        id: "drainage",
        title: "Underground drainage?",
        answer:
          "Yes! Shreema Village is equipped with an underground drainage and sewage system.",
      },
      {
        id: "power",
        title: "Electricity connections?",
        answer:
          "Yes! Electricity connections are provided to each plot, along with streetlighting facilities.",
      },
    ],
  },
  {
    id: "hills",
    label: "Shreema Hills",
    aliases: ["shreema hills", "hills", "bappalige"],
    questions: [
      {
        id: "schools",
        title: "Nearby education",
        answer:
          "Ambika Mahavidyalaya (Ambika College) is listed among the nearby educational institutions.",
      },
      {
        id: "why",
        title: "Why live here?",
        answer:
          "Shreema Hills offers a scenic residential setting with landscaped green spaces, dedicated temple space, and connectivity to Puttur town.",
      },
      {
        id: "roads",
        title: "Roads developed?",
        answer:
          "Yes! The layout features wide asphalted roads with proper markings for convenient movement.",
      },
      {
        id: "water",
        title: "Water facilities",
        answer:
          "The project provides 24/7 water connection points for residents.",
      },
    ],
  },
];

/**
 * Map a single body variable to a known site id + display label.
 * Unmatched params keep the raw text as site_label and empty site.
 */
export function resolveUrSiteFromTemplateBody(raw: string | null | undefined): {
  site: string;
  site_label: string;
} {
  const trimmed = (raw ?? "").trim();
  const site_label = trimmed || "your project";
  if (!trimmed) return { site: "", site_label };

  const normalized = normalizeSiteParam(trimmed);
  for (const faq of UR_SITE_FAQS) {
    if (faq.aliases.some((a) => a === normalized)) {
      return { site: faq.id, site_label: faq.label };
    }
  }
  // Soft contains: "Shreema Heights - Puttur" etc.
  for (const faq of UR_SITE_FAQS) {
    if (
      faq.aliases.some(
        (a) => normalized.includes(a) || a.includes(normalized),
      )
    ) {
      return { site: faq.id, site_label: faq.label };
    }
  }
  return { site: "", site_label };
}

/**
 * Pick the site from template body params.
 *
 * `intro_message_no_call_planned3` fills as:
 *   Hi {{1}}, thank you for contacting {{2}} about {{3}}.
 * so body[0]=name, body[1]=business, body[2]=project/location.
 * We still scan all params for a known-site alias in case order differs.
 */
export function resolveUrSiteFromTemplateBodyParams(
  body: string[] | null | undefined,
): {
  site: string;
  site_label: string;
  raw_site_param: string;
  contact_name: string;
} {
  const params = (body ?? []).map((v) => String(v ?? "").trim());
  const contact_name = params[0] ?? "";

  for (const param of params) {
    if (!param) continue;
    const resolved = resolveUrSiteFromTemplateBody(param);
    if (resolved.site) {
      return {
        site: resolved.site,
        site_label: resolved.site_label,
        raw_site_param: param,
        contact_name,
      };
    }
  }

  // Default for this template: site is {{3}} (last param when 3+).
  // With only 2 params, treat the last as the site. With 1, use {{1}}.
  const raw =
    params.length >= 3
      ? params[2] ?? ""
      : params.length === 2
        ? params[1] ?? ""
        : params[0] ?? "";
  const resolved = resolveUrSiteFromTemplateBody(raw);
  return {
    site: resolved.site,
    site_label: resolved.site_label,
    raw_site_param: raw,
    contact_name,
  };
}

function buildSiteNodes(site: UrSiteFaq): FlowTemplateNode[] {
  const listKey = `list_${site.id}`;
  const otherKey = `other_${site.id}`;
  const callKey = `call_${site.id}`;
  const nodes: FlowTemplateNode[] = [
    {
      node_key: listKey,
      node_type: "send_list",
      config: {
        text: `What would you like to know about *${site.label}*? You can also type your question here.`,
        button_label: "View questions",
        unmatched_capture: {
          var_key: "custom_question",
          next_node_key: "team_thanks",
        },
        sections: [
          {
            title: "Questions",
            rows: site.questions.map((q) => ({
              reply_id: `${site.id}_${q.id}`,
              title: q.title.slice(0, 24),
              next_node_key: `ans_${site.id}_${q.id}`,
            })),
          },
          {
            title: "Other",
            rows: [
              {
                reply_id: `${site.id}_other`,
                title: "Ask your question",
                next_node_key: otherKey,
              },
              {
                reply_id: `${site.id}_call`,
                title: "Call Us",
                next_node_key: callKey,
              },
            ],
          },
        ],
      } satisfies SendListNodeConfig,
    },
  ];

  for (const q of site.questions) {
    nodes.push({
      node_key: `ans_${site.id}_${q.id}`,
      node_type: "send_message",
      config: {
        text: q.answer,
        // Return to the list so more button/list taps still work.
        next_node_key: listKey,
      } satisfies SendMessageNodeConfig,
    });
  }

  nodes.push(
    {
      node_key: otherKey,
      node_type: "collect_input",
      config: {
        prompt_text: ASK_QUESTION_PROMPT,
        var_key: "custom_question",
        next_node_key: "team_thanks",
      } satisfies CollectInputNodeConfig,
    },
    {
      node_key: callKey,
      node_type: "send_message",
      config: {
        text: CALL_US_MESSAGE,
        next_node_key: listKey,
      } satisfies SendMessageNodeConfig,
    },
  );

  return nodes;
}

function buildConditionChain(): FlowTemplateNode[] {
  const sites = UR_SITE_FAQS;
  const nodes: FlowTemplateNode[] = [];
  for (let i = 0; i < sites.length; i += 1) {
    const site = sites[i]!;
    const isLast = i === sites.length - 1;
    nodes.push({
      node_key: `if_${site.id}`,
      node_type: "condition",
      config: {
        subject: "var",
        subject_key: "site",
        operator: "equals",
        value: site.id,
        true_next: `list_${site.id}`,
        false_next: isLast ? "list_unknown" : `if_${sites[i + 1]!.id}`,
      } satisfies ConditionNodeConfig,
    });
  }
  return nodes;
}

function buildAllNodes(): FlowTemplateNode[] {
  const nodes: FlowTemplateNode[] = [
    {
      node_key: "start",
      node_type: "start",
      config: { next_node_key: "thanks" } satisfies StartNodeConfig,
    },
    {
      node_key: "thanks",
      node_type: "send_message",
      config: {
        text: "Happy to help with *{{vars.site_label}}*. Choose a question below, or just type your question.",
        next_node_key: "if_heights",
      } satisfies SendMessageNodeConfig,
    },
    ...buildConditionChain(),
    ...UR_SITE_FAQS.flatMap(buildSiteNodes),
    {
      node_key: "list_unknown",
      node_type: "send_list",
      config: {
        text: "What would you like to ask about this project? You can also type your question here.",
        button_label: "Options",
        unmatched_capture: {
          var_key: "custom_question",
          next_node_key: "team_thanks",
        },
        sections: [
          {
            title: "Other",
            rows: [
              {
                reply_id: "unknown_other",
                title: "Ask your question",
                next_node_key: "other_unknown",
              },
              {
                reply_id: "unknown_call",
                title: "Call Us",
                next_node_key: "call_unknown",
              },
            ],
          },
        ],
      } satisfies SendListNodeConfig,
    },
    {
      node_key: "other_unknown",
      node_type: "collect_input",
      config: {
        prompt_text: ASK_QUESTION_PROMPT,
        var_key: "custom_question",
        next_node_key: "team_thanks",
      } satisfies CollectInputNodeConfig,
    },
    {
      node_key: "call_unknown",
      node_type: "send_message",
      config: {
        text: CALL_US_MESSAGE,
        next_node_key: "list_unknown",
      } satisfies SendMessageNodeConfig,
    },
    {
      node_key: "team_thanks",
      node_type: "send_message",
      config: {
        text: `Thank you. Our team will get in touch with you shortly. You can also call us on *${UR_CALL_NUMBER}*.`,
        next_node_key: "handoff",
      } satisfies SendMessageNodeConfig,
    },
    {
      node_key: "handoff",
      node_type: "handoff",
      config: {
        note: "UR Properties site FAQ — customer asked their own question (see run vars.custom_question / site_label).",
      },
    },
  ];
  return nodes;
}

export const UR_PROPERTIES_SITE_FAQ: FlowTemplate = {
  slug: "ur_properties_site_faq",
  name: "UR Properties site FAQ",
  description:
    "After intro_message_no_call_planned3 (latest outbound), any reply shows that site’s FAQ. List taps keep working; free text → team handoff (no type-loop).",
  icon: "HelpCircle",
  trigger_type: "template_reply",
  trigger_config: {
    template_name: UR_INTRO_TEMPLATE_NAME,
  } satisfies TemplateReplyTriggerConfig,
  fallback_policy: {
    on_unknown_reply: "ignore",
    max_reprompts: 0,
  },
  entry_node_id: "start",
  nodes: buildAllNodes(),
};
