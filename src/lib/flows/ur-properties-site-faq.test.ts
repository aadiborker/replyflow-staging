import { describe, it, expect } from "vitest";
import { validateFlowForActivation } from "./validate";
import { getFlowTemplate } from "./templates";
import {
  isTemplateReplyWithinAge,
  matchesTemplateReplyTrigger,
} from "./engine";
import {
  normalizeSiteParam,
  resolveUrSiteFromTemplateBody,
  resolveUrSiteFromTemplateBodyParams,
  UR_CALL_NUMBER,
  UR_INTRO_TEMPLATE_NAME,
  UR_PROPERTIES_SITE_FAQ,
  UR_SITE_FAQS,
} from "./ur-properties-site-faq";

describe("normalizeSiteParam", () => {
  it("trims, lowercases, and collapses spaces", () => {
    expect(normalizeSiteParam("  Shreema   Heights ")).toBe("shreema heights");
  });
});

describe("resolveUrSiteFromTemplateBody", () => {
  it("maps exact aliases to site ids", () => {
    expect(resolveUrSiteFromTemplateBody("Shreema Nest")).toEqual({
      site: "nest",
      site_label: "Shreema Nest",
    });
    expect(resolveUrSiteFromTemplateBody("theme park")).toEqual({
      site: "theme_park",
      site_label: "Shreema Theme Park",
    });
    expect(resolveUrSiteFromTemplateBody("Yekkuru")).toEqual({
      site: "nest",
      site_label: "Shreema Nest",
    });
  });

  it("maps soft contains for longer location strings", () => {
    expect(resolveUrSiteFromTemplateBody("Shreema Heights - Puttur").site).toBe(
      "heights",
    );
  });

  it("keeps unmatched labels (e.g. Shreema Township) without a site id", () => {
    expect(resolveUrSiteFromTemplateBody("Shreema Township")).toEqual({
      site: "",
      site_label: "Shreema Township",
    });
  });

  it("falls back when empty", () => {
    expect(resolveUrSiteFromTemplateBody("")).toEqual({
      site: "",
      site_label: "your project",
    });
    expect(resolveUrSiteFromTemplateBody(null)).toEqual({
      site: "",
      site_label: "your project",
    });
  });
});

describe("resolveUrSiteFromTemplateBodyParams", () => {
  it("uses body[2] as site for Hi {{1}} / contacting {{2}} / about {{3}}", () => {
    expect(
      resolveUrSiteFromTemplateBodyParams([
        "Riya",
        "U R Properties",
        "Shreema Nest",
      ]),
    ).toEqual({
      site: "nest",
      site_label: "Shreema Nest",
      raw_site_param: "Shreema Nest",
      contact_name: "Riya",
    });
  });

  it("does not treat name or business as the site", () => {
    const resolved = resolveUrSiteFromTemplateBodyParams([
      "Riya",
      "U R Properties",
      "Shreema Township",
    ]);
    expect(resolved.contact_name).toBe("Riya");
    expect(resolved.site).toBe("");
    expect(resolved.site_label).toBe("Shreema Township");
    expect(resolved.raw_site_param).toBe("Shreema Township");
  });

  it("finds a known site even if param order is unusual", () => {
    expect(
      resolveUrSiteFromTemplateBodyParams([
        "Riya",
        "Shreema Hills",
        "U R Properties",
      ]).site,
    ).toBe("hills");
  });
});

describe("matchesTemplateReplyTrigger", () => {
  it("matches the intro template case-insensitively", () => {
    expect(
      matchesTemplateReplyTrigger("Intro_Message_No_Call_Planned3", {
        template_name: UR_INTRO_TEMPLATE_NAME,
      }),
    ).toBe(true);
  });

  it("rejects other templates / blanks", () => {
    expect(
      matchesTemplateReplyTrigger("other_template", {
        template_name: UR_INTRO_TEMPLATE_NAME,
      }),
    ).toBe(false);
    expect(
      matchesTemplateReplyTrigger("intro_message_no_call_planned3", {
        template_name: "",
      }),
    ).toBe(false);
    expect(
      matchesTemplateReplyTrigger(null, {
        template_name: UR_INTRO_TEMPLATE_NAME,
      }),
    ).toBe(false);
  });
});

describe("isTemplateReplyWithinAge", () => {
  const now = Date.parse("2026-05-01T12:00:00.000Z");

  it("accepts a template sent within 24h by default", () => {
    expect(
      isTemplateReplyWithinAge("2026-05-01T01:00:00.000Z", undefined, now),
    ).toBe(true);
  });

  it("rejects a template from a week ago", () => {
    expect(
      isTemplateReplyWithinAge("2026-04-24T12:00:00.000Z", 24, now),
    ).toBe(false);
  });
});

describe("UR_PROPERTIES_SITE_FAQ template", () => {
  it("is registered and activates cleanly", () => {
    const template = getFlowTemplate("ur_properties_site_faq");
    expect(template).toBeTruthy();
    expect(template!.trigger_type).toBe("template_reply");
    expect(template!.trigger_config).toEqual({
      template_name: UR_INTRO_TEMPLATE_NAME,
    });

    const issues = validateFlowForActivation(
      {
        name: UR_PROPERTIES_SITE_FAQ.name,
        trigger_type: UR_PROPERTIES_SITE_FAQ.trigger_type,
        trigger_config:
          UR_PROPERTIES_SITE_FAQ.trigger_config as Record<string, unknown>,
        entry_node_id: UR_PROPERTIES_SITE_FAQ.entry_node_id,
      },
      UR_PROPERTIES_SITE_FAQ.nodes.map((n) => ({
        node_key: n.node_key,
        node_type: n.node_type,
        config: n.config as Record<string, unknown>,
      })),
    );
    const errors = issues.filter((i) => i.severity === "error");
    expect(errors).toEqual([]);
  });

  it("covers all seven FAQ sites plus Ask / Call Us / handoff path", () => {
    expect(UR_SITE_FAQS.map((s) => s.id)).toEqual([
      "heights",
      "nest",
      "theme_park",
      "heritage",
      "city",
      "village",
      "hills",
    ]);
    const keys = new Set(UR_PROPERTIES_SITE_FAQ.nodes.map((n) => n.node_key));
    expect(keys.has("list_unknown")).toBe(true);
    expect(keys.has("call_unknown")).toBe(true);
    expect(keys.has("team_thanks")).toBe(true);
    expect(keys.has("handoff")).toBe(true);
    for (const site of UR_SITE_FAQS) {
      expect(keys.has(`list_${site.id}`)).toBe(true);
      expect(keys.has(`other_${site.id}`)).toBe(true);
      expect(keys.has(`call_${site.id}`)).toBe(true);
      const list = UR_PROPERTIES_SITE_FAQ.nodes.find(
        (n) => n.node_key === `list_${site.id}`,
      );
      expect(list?.config).toMatchObject({
        unmatched_capture: {
          var_key: "custom_question",
          next_node_key: "team_thanks",
        },
      });
      const otherRows = (
        list?.config as {
          sections?: Array<{ rows?: Array<{ title?: string }> }>;
        }
      ).sections?.flatMap((s) => s.rows ?? []) ?? [];
      expect(otherRows.some((r) => r.title === "Call Us")).toBe(true);
      expect(otherRows.some((r) => r.title === "Ask your question")).toBe(true);

      const ask = UR_PROPERTIES_SITE_FAQ.nodes.find(
        (n) => n.node_key === `other_${site.id}`,
      );
      expect(ask?.config).toMatchObject({
        prompt_text: expect.stringContaining(UR_CALL_NUMBER),
      });
      const call = UR_PROPERTIES_SITE_FAQ.nodes.find(
        (n) => n.node_key === `call_${site.id}`,
      );
      expect(call?.config).toMatchObject({
        text: expect.stringContaining(UR_CALL_NUMBER),
        next_node_key: `list_${site.id}`,
      });
      const answer = UR_PROPERTIES_SITE_FAQ.nodes.find((n) =>
        n.node_key.startsWith(`ans_${site.id}_`),
      );
      expect(answer?.config).toMatchObject({
        next_node_key: `list_${site.id}`,
      });
    }
  });
});
