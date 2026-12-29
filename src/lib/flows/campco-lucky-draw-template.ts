import type { FlowTemplate } from "./templates";

export const CAMPCO_LUCKY_DRAW: FlowTemplate = {
  slug: "campco_lucky_draw",
  name: "CAMPCO Chocolates – Lucky Draw",
  description: "Collect names for the lucky draw and share CAMPCO’s social pages.",
  icon: "UserPlus",
  trigger_type: "keyword",
  trigger_config: {
    keywords: ["Campco", "Campco participant", "participate", "participant"],
    match_type: "exact",
  },
  entry_node_id: "start",
  nodes: [
    {
      node_key: "start",
      node_type: "start",
      config: { next_node_key: "ask_name" },
    },
    {
      node_key: "ask_name",
      node_type: "collect_input",
      config: {
        prompt_text: "🍫 Welcome to the CAMPCO Chocolates Lucky Draw!\n\nThank you for participating. Get a chance to win exciting prizes! 🎁\n\nPlease enter your full name to register.",
        var_key: "name",
        next_node_key: "instagram",
      },
    },
    {
      node_key: "instagram",
      node_type: "send_message",
      config: {
        text: "Thank you, {{vars.name}}! 😊\n\nFollow CAMPCO Chocolates on Instagram and Facebook for delicious updates, exciting contests and more! 🍫\n\nTap the buttons below to visit our pages. Once you’ve followed us, tap *Continue* to complete your registration.",
        url_button: {
          title: "Follow on Instagram",
          url: "https://www.instagram.com/campcochocolatesindia/",
        },
        next_node_key: "facebook",
      },
    },
    {
      node_key: "facebook",
      node_type: "send_message",
      config: {
        text: "Follow CAMPCO Chocolates on Facebook. 🍫",
        url_button: {
          title: "Follow on Facebook",
          url: "https://www.facebook.com/campcochocolatesindia/",
        },
        next_node_key: "continue",
      },
    },
    {
      node_key: "continue",
      node_type: "send_buttons",
      config: {
        text: "Tap *Continue* when you’re ready to complete your registration.",
        buttons: [{ reply_id: "campco_lucky_draw_continue", title: "Continue", next_node_key: "confirm" }],
      },
    },
    {
      node_key: "confirm",
      node_type: "send_message",
      config: {
        registration: { campaign: "campco_lucky_draw", name_var: "name" },
        text: "🎉 Thank you, {{vars.name}}!\n\nYou’re registered for the *CAMPCO Chocolates Lucky Draw!* 🎁\n\nThe results will be announced soon. Stay tuned to our social pages for the winners’ announcement.\n\nGood luck! 🍫",
      },
    },
  ],
};
