"use client";

/**
 * Flow-level trigger editor (keyword / first inbound / manual).
 * Shared by the list-view Trigger panel and the canvas Start node sheet
 * so canvas users aren't forced to switch to List to set keywords.
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { type ValidationIssue } from "@/lib/flows/validate";
import { IssueLine } from "../validation-panel";
import { useFlowEditor } from "../flow-editor-state";

function KeywordsInput({
  keywords,
  onChange,
  t,
}: {
  keywords: string[];
  onChange: (keywords: string[]) => void;
  t: ReturnType<typeof useTranslations>;
}) {
  const [draft, setDraft] = useState(keywords.join(", "));

  function commit() {
    const parsed = draft
      .split(",")
      .map((k) => k.trim())
      .filter(Boolean);
    setDraft(parsed.join(", "));
    onChange(parsed);
  }

  return (
    <Input
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
        }
      }}
      placeholder={t("keywordsPlaceholder")}
      className="bg-muted"
    />
  );
}

export function FlowTriggerFields({
  className,
  showTitle = true,
}: {
  className?: string;
  showTitle?: boolean;
}) {
  const t = useTranslations("Flows.builder");
  const { state, setState, issues } = useFlowEditor();
  const triggerIssues = issues.filter((i) => i.scope === "trigger");

  return (
    <div className={className}>
      {showTitle && (
        <h3 className="text-foreground mb-3 text-sm font-semibold">
          {t("triggerTitle")}
        </h3>
      )}
      <div className="flex flex-col gap-3">
        <div>
          <label className="text-muted-foreground mb-1 block text-xs">
            {t("whenLabel")}
          </label>
          <Select
            value={state.trigger_type}
            onValueChange={(v) =>
              setState((s) => ({
                ...s,
                trigger_type: v as typeof s.trigger_type,
                trigger_config:
                  v === "keyword"
                    ? { keywords: [], match_type: "word" }
                    : v === "template_reply"
                      ? { template_name: "" }
                      : {},
              }))
            }
          >
            <SelectTrigger className="w-full bg-muted">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="keyword">
                {t("triggerKeywordTitle")}
              </SelectItem>
              <SelectItem value="first_inbound_message">
                {t("triggerFirstInboundTitle")}
              </SelectItem>
              <SelectItem value="template_reply">
                {t("triggerTemplateReplyTitle")}
              </SelectItem>
              <SelectItem value="manual">
                {t("triggerManualTitle")}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
        {state.trigger_type === "template_reply" && (
          <div>
            <label className="text-muted-foreground mb-1 block text-xs">
              {t("templateNameLabel")}
            </label>
            <Input
              value={
                typeof state.trigger_config.template_name === "string"
                  ? state.trigger_config.template_name
                  : ""
              }
              onChange={(e) =>
                setState((s) => ({
                  ...s,
                  trigger_config: {
                    ...s.trigger_config,
                    template_name: e.target.value,
                  },
                }))
              }
              placeholder={t("templateNamePlaceholder")}
              className="bg-muted"
            />
            <p className="text-muted-foreground mt-1 text-[11px] leading-snug">
              {t.raw("templateNameHint")}
            </p>
          </div>
        )}
        {state.trigger_type === "keyword" && (
          <>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={state.trigger_config.also_first_inbound === true}
                onCheckedChange={(checked) => setState((s) => ({
                  ...s,
                  trigger_config: { ...s.trigger_config, also_first_inbound: checked === true },
                }))}
              />
              {t("alsoFirstInbound")}
            </label>
            <p className="text-xs text-muted-foreground">{t("alsoFirstInboundHint")}</p>
            <div>
              <label className="text-muted-foreground mb-1 block text-xs">
                {t("keywordsLabel")}
              </label>
              <KeywordsInput
                keywords={
                  Array.isArray(state.trigger_config.keywords)
                    ? (state.trigger_config.keywords as string[])
                    : []
                }
                onChange={(keywords) =>
                  setState((s) => ({
                    ...s,
                    trigger_config: { ...s.trigger_config, keywords },
                  }))
                }
                t={t}
              />
            </div>
            <div>
              <label className="text-muted-foreground mb-1 block text-xs">
                {t("matchTypeLabel")}
              </label>
              <Select
                value={(() => {
                  const raw =
                    typeof state.trigger_config.match_type === "string"
                      ? state.trigger_config.match_type
                      : "word";
                  // Legacy "contains" is whole-word now — show Whole word.
                  if (raw === "contains") return "word";
                  if (
                    raw === "word" ||
                    raw === "exact" ||
                    raw === "substring"
                  ) {
                    return raw;
                  }
                  return "word";
                })()}
                onValueChange={(v) =>
                  setState((s) => ({
                    ...s,
                    trigger_config: {
                      ...s.trigger_config,
                      match_type: v,
                    },
                  }))
                }
              >
                <SelectTrigger className="w-full bg-muted">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="word">{t("matchWord")}</SelectItem>
                  <SelectItem value="exact">{t("matchExact")}</SelectItem>
                  <SelectItem value="substring">
                    {t("matchSubstring")}
                  </SelectItem>
                </SelectContent>
              </Select>
              <p className="text-muted-foreground mt-1 text-[11px] leading-snug">
                {t("matchWordHint")}
              </p>
            </div>
          </>
        )}
      </div>
      {triggerIssues.length > 0 && (
        <div className="mt-3 flex flex-col gap-1">
          {triggerIssues.map((i: ValidationIssue, ix: number) => (
            <IssueLine key={ix} issue={i} />
          ))}
        </div>
      )}
    </div>
  );
}
