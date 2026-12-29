import type { FlowTemplate } from "./templates";

export const CAMPCO_DYNAMIC_SHOP: FlowTemplate = {
  slug: "campco_dynamic_shop",
  name: "CAMPCO Chocolates shop (Shopify catalogue)",
  description: "Browse the synced Shopify catalogue, open the website, or chat with the CAMPCO team.",
  icon: "MessageSquare",
  trigger_type: "keyword",
  trigger_config: { keywords: ["campcotest"], match_type: "exact" },
  fallback_policy: { on_unknown_reply: "ignore" },
  entry_node_id: "start",
  nodes: [
    { node_key: "start", node_type: "start", config: { next_node_key: "welcome" } },
    {
      node_key: "welcome",
      node_type: "send_buttons",
      config: {
        text: "Hi! Welcome to *CAMPCO* 🍫 How can we help you today?",
        buttons: [
          { reply_id: "browse", title: "Browse products", next_node_key: "catalogue" },
          { reply_id: "website", title: "Open full website", next_node_key: "website" },
          { reply_id: "team", title: "Chat with our team", next_node_key: "team" },
        ],
      },
    },
    {
      node_key: "catalogue",
      node_type: "send_list",
      config: {
        shopify_catalogue: true,
        text: "Choose a category to browse CAMPCO products.",
        button_label: "Browse products",
        sections: [{ rows: [
          { reply_id: "catalogue_website", title: "Open full website", next_node_key: "website" },
        ] }],
      },
    },
    {
      node_key: "website",
      node_type: "send_message",
      config: {
        // Leaf node — send the link only; do not bounce back to the start menu.
        text: "Open the full CAMPCO website here: https://campcocart.com",
      },
    },
    {
      // Plain prompt only — buttons next to "type your question" confuse
      // customers into tapping away instead of messaging the team.
      node_key: "team",
      node_type: "collect_input",
      config: {
        prompt_text: "Sure! Type your question here.",
        var_key: "custom_question",
        next_node_key: "team_thanks",
      },
    },
    {
      node_key: "team_thanks",
      node_type: "send_message",
      config: {
        text: "Thanks — our team will get back to you shortly.",
        next_node_key: "handoff",
      },
    },
    {
      node_key: "handoff",
      node_type: "handoff",
      config: {
        note: "Customer asked the CAMPCO team (see run vars.custom_question).",
      },
    },
  ],
};
