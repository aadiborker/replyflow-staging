import { expect, it } from "vitest";
import { matchReplyId } from "./engine";
import { getFlowTemplate } from "./templates";
import { validateFlowForActivation } from "./validate";

it("registers the CAMPCO draw only after the Continue quick reply", () => {
  const template = getFlowTemplate("campco_lucky_draw")!;
  const flow = { ...template, trigger_config: { ...template.trigger_config } };
  const nodes = template.nodes.map((node) => ({ ...node, config: { ...node.config } }));
  expect(validateFlowForActivation(flow, nodes)).toEqual([]);
  expect(flow.trigger_config).toMatchObject({
    keywords: ["Campco", "Campco participant", "participate", "participant"],
    match_type: "exact",
  });
  const find = (key: string) => nodes.find((node) => node.node_key === key)!;
  expect(find("ask_name").config).toMatchObject({ var_key: "name", next_node_key: "instagram" });
  expect(find("instagram").config).toMatchObject({
    url_button: { title: "Follow on Instagram", url: "https://www.instagram.com/campcochocolatesindia/" },
    next_node_key: "facebook",
  });
  expect(find("facebook").config).toMatchObject({
    url_button: { title: "Follow on Facebook", url: "https://www.facebook.com/campcochocolatesindia/" },
    next_node_key: "continue",
  });
  expect(matchReplyId(find("continue"), "campco_lucky_draw_continue")).toBe("confirm");
  expect(find("confirm").config).toMatchObject({
    registration: { campaign: template.slug, name_var: "name" },
  });
});
