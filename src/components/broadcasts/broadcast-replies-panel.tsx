"use client";

import Link from "next/link";
import { ExternalLink, Loader2, MessageCircle } from "lucide-react";
import { useTranslations } from "next-intl";

import type { BroadcastReplyRow } from "@/lib/broadcasts/replies";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface BroadcastRepliesPanelProps {
  rows: BroadcastReplyRow[];
  loading: boolean;
  error: string | null;
  repliedTotal: number;
}

export function BroadcastRepliesPanel({
  rows,
  loading,
  error,
  repliedTotal,
}: BroadcastRepliesPanelProps) {
  const t = useTranslations("Broadcasts.detail.replies");

  return (
    <div
      id="broadcast-replies-panel"
      className="rounded-xl border border-indigo-500/20 bg-indigo-500/5 p-4"
    >
      <div className="mb-3 flex items-center gap-2">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-700">
          <MessageCircle className="h-4 w-4" />
        </div>
        <div>
          <h3 className="text-sm font-medium text-foreground">{t("title")}</h3>
          <p className="text-xs text-muted-foreground">
            {t("subtitle", { count: repliedTotal })}
          </p>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          {t("loading")}
        </div>
      ) : error ? (
        <p className="text-sm text-red-700">{error}</p>
      ) : rows.length === 0 ? (
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t("empty")}
        </p>
      ) : (
        <ul className="divide-y divide-border/80 overflow-hidden rounded-lg border border-border bg-card/70">
          {rows.map((row) => {
            const href =
              row.conversationId && row.messageId
                ? `/inbox?c=${row.conversationId}&m=${row.messageId}`
                : row.conversationId
                  ? `/inbox?c=${row.conversationId}`
                  : null;

            return (
              <li
                key={row.recipientId}
                className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="truncate text-sm font-medium text-foreground">
                      {row.contactName}
                    </span>
                    <span className="truncate font-mono text-[11px] text-muted-foreground">
                      {row.phone}
                    </span>
                  </div>
                  <p className="line-clamp-3 whitespace-pre-wrap text-sm text-foreground/90">
                    {row.preview}
                  </p>
                  {row.repliedAt ? (
                    <p className="text-[11px] text-muted-foreground">
                      {new Date(row.repliedAt).toLocaleString()}
                    </p>
                  ) : null}
                </div>
                {href ? (
                  <Link
                    href={href}
                    className={cn(
                      buttonVariants({ variant: "outline", size: "sm" }),
                      "shrink-0 self-start",
                    )}
                  >
                    {t("openChat")}
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Link>
                ) : (
                  <span className="self-start text-[11px] text-muted-foreground">
                    {t("noChat")}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
