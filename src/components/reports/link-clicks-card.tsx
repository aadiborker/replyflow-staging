"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { siteUrl } from "@/lib/site";
import { useAuth } from "@/hooks/use-auth";
import {
  formatExportTimestamp,
  ReportExportButtons,
} from "@/components/reports/report-export-buttons";
import { cn } from "@/lib/utils";

type LinkRow = {
  id: string;
  code: string;
  label: string | null;
  destination_url: string;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  source_kind: string;
  click_count: number;
};

type CampaignGroup = {
  key: string;
  campaign: string;
  clicks: number;
  linkCount: number;
  links: LinkRow[];
};

type State =
  | { status: "idle" | "loading" }
  | { status: "error"; message: string }
  | {
      status: "success";
      total_links: number;
      total_clicks: number;
      truncated: boolean;
      links: LinkRow[];
    };

function formatCount(n: number): string {
  return new Intl.NumberFormat(undefined).format(n);
}

function campaignKey(row: LinkRow): string {
  return row.utm_campaign?.trim() || "—";
}

function groupByCampaign(links: LinkRow[]): CampaignGroup[] {
  const map = new Map<string, CampaignGroup>();
  for (const link of links) {
    const key = campaignKey(link);
    const existing = map.get(key);
    if (existing) {
      existing.clicks += Number(link.click_count) || 0;
      existing.linkCount += 1;
      existing.links.push(link);
    } else {
      map.set(key, {
        key,
        campaign: key,
        clicks: Number(link.click_count) || 0,
        linkCount: 1,
        links: [link],
      });
    }
  }
  return [...map.values()].sort((a, b) => b.clicks - a.clicks);
}

export function LinkClicksCard() {
  const t = useTranslations("Reports");
  const { account } = useAuth();
  const [state, setState] = useState<State>({ status: "idle" });
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [activeCampaign, setActiveCampaign] = useState<string | "all">("all");

  const load = useCallback(async () => {
    setState({ status: "loading" });
    setExpanded(new Set());
    setActiveCampaign("all");
    try {
      const res = await fetch("/api/reports/link-clicks");
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        total_links?: number;
        total_clicks?: number;
        truncated?: boolean;
        links?: LinkRow[];
      };
      if (!res.ok) {
        setState({
          status: "error",
          message: json.error || t("linkClicksError"),
        });
        return;
      }
      setState({
        status: "success",
        total_links: json.total_links ?? 0,
        total_clicks: json.total_clicks ?? 0,
        truncated: Boolean(json.truncated),
        links: json.links ?? [],
      });
    } catch {
      setState({ status: "error", message: t("linkClicksError") });
    }
  }, [t]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Refresh this card when its loader changes.
    void load();
  }, [load]);

  const groups = useMemo(
    () => (state.status === "success" ? groupByCampaign(state.links) : []),
    [state],
  );

  const visibleGroups = useMemo(() => {
    if (activeCampaign === "all") return groups;
    return groups.filter((g) => g.key === activeCampaign);
  }, [groups, activeCampaign]);

  function toggleGroup(key: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  return (
    <Card className="h-full">
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
        <div className="min-w-0 space-y-1">
          <CardTitle>{t("linkClicksTitle")}</CardTitle>
          <CardDescription>{t("linkClicksDescription")}</CardDescription>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="shrink-0"
          onClick={() => void load()}
          disabled={state.status === "loading"}
        >
          {t("linkClicksRefresh")}
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {state.status === "loading" || state.status === "idle" ? (
          <p className="text-sm text-muted-foreground">{t("loading")}</p>
        ) : null}
        {state.status === "error" ? (
          <p className="text-sm text-destructive">{state.message}</p>
        ) : null}
        {state.status === "success" ? (
          <>
            <div className="flex flex-wrap gap-6 text-sm">
              <div>
                <div className="text-muted-foreground">
                  {t("linkClicksTotalClicks")}
                </div>
                <div className="text-2xl font-semibold tabular-nums">
                  {formatCount(state.total_clicks)}
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">
                  {t("linkClicksTrackedLinks")}
                </div>
                <div className="text-2xl font-semibold tabular-nums">
                  {formatCount(state.total_links)}
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">
                  {t("linkClicksCampaigns")}
                </div>
                <div className="text-2xl font-semibold tabular-nums">
                  {formatCount(groups.length)}
                </div>
              </div>
            </div>

            {state.links.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t("linkClicksEmpty")}
              </p>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={activeCampaign === "all" ? "default" : "outline"}
                    onClick={() => setActiveCampaign("all")}
                  >
                    {t("linkClicksFilterAll")}
                  </Button>
                  {groups.map((group) => (
                    <Button
                      key={group.key}
                      type="button"
                      size="sm"
                      variant={
                        activeCampaign === group.key ? "default" : "outline"
                      }
                      onClick={() => setActiveCampaign(group.key)}
                    >
                      {group.campaign === "—"
                        ? t("linkClicksNoCampaign")
                        : group.campaign}{" "}
                      ({formatCount(group.clicks)})
                    </Button>
                  ))}
                </div>

                <div className="overflow-hidden rounded-md border border-border">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-muted/50 text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-medium">
                          {t("linkClicksColCampaign")}
                        </th>
                        <th className="px-3 py-2 font-medium text-right">
                          {t("linkClicksColLinks")}
                        </th>
                        <th className="px-3 py-2 font-medium text-right">
                          {t("linkClicksColClicks")}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleGroups.map((group) => {
                        const isOpen = expanded.has(group.key);
                        return (
                          <GroupRows
                            key={group.key}
                            group={group}
                            isOpen={isOpen}
                            onToggle={() => toggleGroup(group.key)}
                            t={t}
                          />
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {state.truncated ? (
                  <p className="text-xs text-muted-foreground">
                    {t("linkClicksTruncated", {
                      shown: state.links.length,
                      total: state.total_links,
                    })}
                  </p>
                ) : null}
              </>
            )}

            <ReportExportButtons
              disabled={state.links.length === 0}
              fileStem="link-clicks"
              sheetName="Link clicks"
              title={t("linkClicksTitle")}
              subtitle={t("linkClicksDescription")}
              headers={[
                t("linkClicksColLabel"),
                "URL",
                t("linkClicksColCampaign"),
                t("linkClicksColContent"),
                t("linkClicksColClicks"),
              ]}
              rows={[
                ...state.links.map((row) => [
                  row.label || row.utm_content || row.code,
                  siteUrl(`/l/${row.code}`),
                  row.utm_campaign || "",
                  row.utm_content || "",
                  String(row.click_count),
                ]),
                [
                  t("exportTotal"),
                  "",
                  "",
                  "",
                  String(state.total_clicks),
                ],
              ]}
              meta={[
                {
                  label: t("exportPdfCompany"),
                  value: account?.name?.trim() || "—",
                },
                {
                  label: t("exportPdfGeneratedAt"),
                  value: formatExportTimestamp(),
                },
                {
                  label: t("linkClicksTotalClicks"),
                  value: formatCount(state.total_clicks),
                },
                {
                  label: t("linkClicksTrackedLinks"),
                  value: formatCount(state.total_links),
                },
              ]}
            />
            <p className="text-xs text-muted-foreground">
              {t("linkClicksHint")}
            </p>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}

function GroupRows({
  group,
  isOpen,
  onToggle,
  t,
}: {
  group: CampaignGroup;
  isOpen: boolean;
  onToggle: () => void;
  t: ReturnType<typeof useTranslations<"Reports">>;
}) {
  return (
    <>
      <tr className="border-t border-border">
        <td className="px-3 py-2">
          <button
            type="button"
            onClick={onToggle}
            className="flex w-full items-center gap-2 text-left font-medium text-foreground hover:text-primary-text"
          >
            {isOpen ? (
              <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
            ) : (
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            )}
            <span>
              {group.campaign === "—"
                ? t("linkClicksNoCampaign")
                : group.campaign}
            </span>
          </button>
        </td>
        <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
          {formatCount(group.linkCount)}
        </td>
        <td className="px-3 py-2 text-right tabular-nums font-medium">
          {formatCount(group.clicks)}
        </td>
      </tr>
      {isOpen
        ? group.links.map((row) => (
            <tr
              key={row.id}
              className={cn("border-t border-border/60 bg-muted/20")}
            >
              <td className="px-3 py-2 pl-10" colSpan={1}>
                <div className="font-medium text-foreground">
                  {row.label || row.utm_content || row.code}
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {row.utm_content ? `${row.utm_content} · ` : null}
                  {siteUrl(`/l/${row.code}`)}
                </div>
              </td>
              <td className="px-3 py-2 text-right text-xs text-muted-foreground">
                {row.source_kind || "—"}
              </td>
              <td className="px-3 py-2 text-right tabular-nums">
                {formatCount(row.click_count)}
              </td>
            </tr>
          ))
        : null}
    </>
  );
}
