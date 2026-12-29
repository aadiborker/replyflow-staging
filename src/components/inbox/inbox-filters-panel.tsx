"use client";

import { useTranslations } from "next-intl";
import { Filter, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { Tag } from "@/types";
import { INBOX_RECENT_DAYS } from "@/lib/inbox/conversations";

export type InboxDateRange = "1d" | "7d" | "30d" | "all";

export interface InboxAdvancedFilters {
  hasReply: boolean;
  dateRange: InboxDateRange;
  broadcastId: string | null;
  templateName: string | null;
  tagIds: string[];
  company: string | null;
}

export interface BroadcastOption {
  id: string;
  name: string;
}

interface InboxFiltersPanelProps {
  filters: InboxAdvancedFilters;
  onChange: (next: InboxAdvancedFilters) => void;
  tags: Tag[];
  companies: string[];
  broadcasts: BroadcastOption[];
  templates: string[];
  activeCount: number;
}

export function dateRangeToSince(range: InboxDateRange): string | null {
  if (range === "all") return null;
  const days = range === "1d" ? 1 : range === "7d" ? INBOX_RECENT_DAYS : 30;
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  return cutoff.toISOString();
}

export function InboxFiltersPanel({
  filters,
  onChange,
  tags,
  companies,
  broadcasts,
  templates,
  activeCount,
}: InboxFiltersPanelProps) {
  const t = useTranslations("Inbox.conversationList");

  function patch(partial: Partial<InboxAdvancedFilters>) {
    onChange({ ...filters, ...partial });
  }

  function clearAll() {
    onChange({
      hasReply: false,
      dateRange: "7d",
      broadcastId: null,
      templateName: null,
      tagIds: [],
      company: null,
    });
  }

  return (
    <Popover>
      <PopoverTrigger
        aria-label={t("filters")}
        render={
          <button
            type="button"
            className={cn(
              "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium whitespace-nowrap transition-colors",
              activeCount > 0
                ? "border-transparent bg-primary text-primary-foreground"
                : "border-border bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          />
        }
      >
        <Filter className="size-3.5" />
        {t("filters")}
        {activeCount > 0 ? (
          <span className="tabular-nums">{activeCount}</span>
        ) : null}
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-80 max-h-[min(28rem,70vh)] space-y-4 overflow-y-auto border-border bg-popover p-3"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium text-popover-foreground">
            {t("filters")}
          </p>
          {activeCount > 0 ? (
            <button
              type="button"
              onClick={clearAll}
              className="text-[11px] text-muted-foreground hover:text-foreground"
            >
              {t("clearAll")}
            </button>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <Label className="text-[11px] uppercase tracking-wide text-muted-foreground">
            {t("hasReply")}
          </Label>
          <button
            type="button"
            onClick={() => patch({ hasReply: !filters.hasReply })}
            className={cn(
              "flex w-full items-center justify-between rounded-md border px-3 py-2 text-sm",
              filters.hasReply
                ? "border-primary bg-primary/10 text-foreground"
                : "border-border text-muted-foreground hover:bg-muted",
            )}
          >
            <span>{t("hasReplyHint")}</span>
            <span className="text-[11px] font-medium">
              {filters.hasReply ? t("on") : t("off")}
            </span>
          </button>
        </div>

        <div className="space-y-1.5">
          <Label className="text-[11px] uppercase tracking-wide text-muted-foreground">
            {t("dateRange")}
          </Label>
          <Select
            value={filters.dateRange}
            onValueChange={(value) =>
              patch({ dateRange: value as InboxDateRange })
            }
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="1d">{t("dateRange1d")}</SelectItem>
              <SelectItem value="7d">{t("dateRange7d")}</SelectItem>
              <SelectItem value="30d">{t("dateRange30d")}</SelectItem>
              <SelectItem value="all">{t("dateRangeAll")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label className="text-[11px] uppercase tracking-wide text-muted-foreground">
            {t("broadcast")}
          </Label>
          <Select
            value={filters.broadcastId ?? "__any__"}
            onValueChange={(value) =>
              patch({ broadcastId: value === "__any__" ? null : value })
            }
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder={t("anyBroadcast")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__any__">{t("anyBroadcast")}</SelectItem>
              {broadcasts.map((b) => (
                <SelectItem key={b.id} value={b.id}>
                  {b.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label className="text-[11px] uppercase tracking-wide text-muted-foreground">
            {t("template")}
          </Label>
          <Select
            value={filters.templateName ?? "__any__"}
            onValueChange={(value) =>
              patch({ templateName: value === "__any__" ? null : value })
            }
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder={t("anyTemplate")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__any__">{t("anyTemplate")}</SelectItem>
              {templates.map((name) => (
                <SelectItem key={name} value={name}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {tags.length > 0 ? (
          <div className="space-y-1.5">
            <Label className="text-[11px] uppercase tracking-wide text-muted-foreground">
              {t("tags")}
            </Label>
            <div className="max-h-36 space-y-1 overflow-y-auto rounded-md border border-border p-2">
              {tags.map((tag) => {
                const checked = filters.tagIds.includes(tag.id);
                return (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() =>
                      patch({
                        tagIds: checked
                          ? filters.tagIds.filter((id) => id !== tag.id)
                          : [...filters.tagIds, tag.id],
                      })
                    }
                    className={cn(
                      "flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm",
                      checked ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted/60",
                    )}
                  >
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: tag.color }}
                    />
                    <span className="truncate">{tag.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {companies.length > 0 ? (
          <div className="space-y-1.5">
            <Label className="text-[11px] uppercase tracking-wide text-muted-foreground">
              {t("company")}
            </Label>
            <Select
              value={filters.company ?? "__any__"}
              onValueChange={(value) =>
                patch({ company: value === "__any__" ? null : value })
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder={t("allCompanies")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__any__">{t("allCompanies")}</SelectItem>
                {companies.map((co) => (
                  <SelectItem key={co} value={co}>
                    {co}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}

        <Button type="button" variant="outline" size="sm" className="w-full" onClick={clearAll}>
          <X className="mr-1.5 size-3.5" />
          {t("clearAll")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
