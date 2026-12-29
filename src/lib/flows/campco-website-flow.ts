import type { FlowTemplate } from "./templates";
import { CAMPCO_SITE } from "@/lib/shopify/campco-website-catalogue";

export const CAMPCO_WEBSITE_FLOW: FlowTemplate = {
  slug: "campco_flow_website",
  name: "Campco Flow Website",
  description: "Browse CAMPCO Cart’s public catalogue, track an order, or get help.",
  icon: "MessageSquare",
  trigger_type: "keyword",
  trigger_config: { keywords: ["Adi"], match_type: "exact" },
  fallback_policy: { on_unknown_reply: "ignore" },
  entry_node_id: "start",
  nodes: [
    { node_key: "start", node_type: "start", config: { next_node_key: "welcome" } },
    {
      node_key: "welcome", node_type: "send_buttons", config: {
        text: "Hi! Welcome to *CAMPCO* 🍫 What can we help you with today?",
        buttons: [
          { reply_id: "shop", title: "Shop products", next_node_key: "catalogue" },
          { reply_id: "track", title: "Track my order", next_node_key: "order_number" },
          { reply_id: "help", title: "Get help", next_node_key: "help" },
        ],
      },
    },
    {
      node_key: "catalogue", node_type: "send_list", config: {
        campco_website_catalogue: true,
        text: "What would you like to shop for?",
        button_label: "Browse products",
        sections: [],
      },
    },
    { node_key: "order_number", node_type: "collect_input", config: {
      prompt_text: "Please send the order number from your CAMPCO confirmation, for example #1234.",
      var_key: "order_id", next_node_key: "order_status",
    } },
    { node_key: "order_status", node_type: "send_message", config: {
      text: "Checking your CAMPCO order.",
      shopify_order_status_from_var: "order_id",
      shopify_order_verify_contact: true,
      next_node_key: "order_next",
    } },
    { node_key: "order_next", node_type: "send_buttons", config: {
      text: "Need anything else with your order?",
      buttons: [
        { reply_id: "retry", title: "Check another order", next_node_key: "order_number" },
        { reply_id: "team", title: "Chat with our team", next_node_key: "team" },
      ],
    } },
    { node_key: "help", node_type: "send_list", config: {
      text: "What do you need help with?",
      button_label: "Help options",
      sections: [{ rows: [
        { reply_id: "delivery", title: "Delivery & returns", next_node_key: "policies" },
        { reply_id: "issue", title: "Order issue", next_node_key: "order_issue" },
        { reply_id: "bulk", title: "Bulk & distributor", next_node_key: "trade" },
        { reply_id: "team", title: "Chat with our team", next_node_key: "team" },
      ] }],
    } },
    { node_key: "policies", node_type: "send_message", config: {
      text: `Check delivery availability and fees at checkout.\nShipping policy: ${CAMPCO_SITE}/policies/shipping-policy\nReturns: ${CAMPCO_SITE}/policies/refund-policy`,
    } },
    { node_key: "trade", node_type: "send_message", config: {
      text: `Explore CAMPCO’s industrial range: ${CAMPCO_SITE}/pages/industrial-products\nDistributor enquiries: ${CAMPCO_SITE}/pages/distributor\nFor bulk orders, tell our team what product and quantity you need.`,
      next_node_key: "handoff",
    } },
    { node_key: "order_issue", node_type: "send_message", config: {
      text: "Please share your order number and what happened. Our team will help.",
      next_node_key: "handoff",
    } },
    { node_key: "team", node_type: "send_message", config: {
      text: "Please type your question here and our team will get back to you.",
      next_node_key: "handoff",
    } },
    { node_key: "handoff", node_type: "handoff", config: {
      note: "Customer requested help in Campco Flow Website.",
    } },
  ],
};
