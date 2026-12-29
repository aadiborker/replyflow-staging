"use client";

import { cn } from "@/lib/utils";
import type { Message, MessageReaction } from "@/types";
import {
  Clock,
  Check,
  CheckCheck,
  XCircle,
  MapPin,
  LayoutTemplate,
  CornerDownLeft,
  Sparkles,
  ExternalLink,
  Phone,
  RefreshCw,
  Loader2,
} from "lucide-react";
import { format } from "date-fns";
import { ReplyQuote } from "./reply-quote";
import { MessageReactions } from "./message-reactions";
import {
  MediaAudioBubble,
  MediaDocumentBubble,
  MediaImageBubble,
  MediaUnavailable,
  MediaVideoBubble,
} from "./message-media";
import { InteractivePreview } from "@/components/interactive/interactive-preview";
import { WhatsAppFormattedText } from "@/components/whatsapp/formatted-text";
import { isTemplateCtaPayload } from "@/lib/whatsapp/template-url-button";
import { useTranslations } from "next-intl";

function FormattedBubbleText({
  text,
  fallback,
  className,
}: {
  text: string;
  fallback?: string;
  className?: string;
}) {
  const value = text || fallback || "";
  return (
    <p className={className ?? "whitespace-pre-wrap break-words text-sm"}>
      <WhatsAppFormattedText text={value} />
    </p>
  );
}

interface MessageBubbleProps {
  message: Message;
  /** Pre-computed quote info for messages that reply to another. */
  reply?: { authorLabel: string; preview: string } | null;
  reactions?: MessageReaction[];
  currentUserId?: string;
  onToggleReaction?: (emoji: string) => void;
  /**
   * Opens the thread's media viewer on this message. Only images and videos
   * call it; omitted when the parent renders no viewer, in which case media
   * stays inline and non-clickable.
   */
  onOpenMedia?: (messageId: string) => void;
  /** Resend a failed outbound message (creates a new bubble). */
  onRetry?: (messageId: string) => void;
  retrying?: boolean;
}

function StatusIcon({ status }: { status: Message["status"] }) {
  switch (status) {
    case "sending":
      return <Clock className="h-3 w-3 text-muted-foreground" />;
    case "sent":
      return <Check className="h-3 w-3 text-muted-foreground" />;
    case "delivered":
      return <CheckCheck className="h-3 w-3 text-muted-foreground" />;
    case "read":
      return <CheckCheck className="h-3 w-3 text-blue-700" />;
    case "failed":
      return <XCircle className="h-3 w-3 text-red-700" />;
    default:
      return null;
  }
}

function MessageContent({
  message,
  t,
  onOpenMedia,
}: {
  message: Message;
  t: ReturnType<typeof useTranslations>;
  onOpenMedia?: (messageId: string) => void;
}) {
  // Passed to the media bubbles as a no-arg callback; `undefined` when the
  // parent wired up no viewer, which is what makes them non-clickable.
  const openMedia = onOpenMedia ? () => onOpenMedia(message.id) : undefined;
  const text = message.content_text?.trim() ?? "";

  switch (message.content_type) {
    case "text":
      return <FormattedBubbleText text={text} fallback={t("emptyMessage")} />;

    case "image":
      return (
        <div>
          {message.media_url ? (
            <MediaImageBubble message={message} onOpen={openMedia} t={t} />
          ) : (
            <MediaUnavailable label={t("photo")} t={t} />
          )}
          {(text || !message.media_url) && (
            <FormattedBubbleText
              text={text}
              fallback={t("photo")}
              className="mt-1 whitespace-pre-wrap break-words text-sm"
            />
          )}
        </div>
      );

    case "video":
      return (
        <div>
          {message.media_url ? (
            <MediaVideoBubble message={message} onOpen={openMedia} t={t} />
          ) : (
            <MediaUnavailable label={t("video")} t={t} />
          )}
          {(text || !message.media_url) && (
            <FormattedBubbleText
              text={text}
              fallback={t("video")}
              className="mt-1 whitespace-pre-wrap break-words text-sm"
            />
          )}
        </div>
      );

    case "audio":
      return (
        <div>
          {message.media_url ? (
            <MediaAudioBubble message={message} t={t} />
          ) : (
            <MediaUnavailable label={t("audio")} t={t} />
          )}
          {!message.media_url && (
            <p className="mt-1 text-sm">{t("audio")}</p>
          )}
        </div>
      );

    case "document":
      if (!message.media_url) {
        return (
          <FormattedBubbleText text={text} fallback={t("document")} />
        );
      }
      return <MediaDocumentBubble message={message} t={t} />;

    case "template": {
      const cta = isTemplateCtaPayload(message.interactive_payload)
        ? message.interactive_payload
        : null;
      return (
        <div>
          <span className="mb-1 inline-flex items-center gap-1 rounded bg-primary/20 px-1.5 py-0.5 text-[10px] font-medium text-primary-text">
            <LayoutTemplate className="h-3 w-3" />
            {message.template_name || t("template")}
          </span>
          <FormattedBubbleText
            text={text}
            fallback={message.template_name || t("template")}
            className="mt-1 whitespace-pre-wrap break-words text-sm"
          />
          {cta && cta.buttons.length > 0 && (
            <div className="mt-2 flex flex-col gap-1 border-t border-primary-foreground/20 pt-2">
              {cta.buttons.map((btn, i) => {
                if (btn.type === "URL") {
                  return (
                    <a
                      key={`${btn.type}-${i}`}
                      href={btn.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-medium underline-offset-2 hover:underline"
                    >
                      <ExternalLink className="size-3 shrink-0 opacity-80" />
                      <span className="truncate">{btn.text}</span>
                    </a>
                  );
                }
                if (btn.type === "PHONE_NUMBER") {
                  return (
                    <a
                      key={`${btn.type}-${i}`}
                      href={`tel:${btn.phone_number}`}
                      className="inline-flex items-center gap-1.5 text-xs font-medium"
                    >
                      <Phone className="size-3 shrink-0 opacity-80" />
                      <span className="truncate">{btn.text}</span>
                    </a>
                  );
                }
                return (
                  <span
                    key={`${btn.type}-${i}`}
                    className="inline-flex items-center gap-1.5 text-xs font-medium opacity-90"
                  >
                    {btn.text}
                  </span>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    case "location":
      return (
        <div className="flex items-center gap-2 text-sm">
          <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span>{text || t("locationShared")}</span>
        </div>
      );

    case "interactive": {
      // Three cases share content_type='interactive':
      //  - OUTBOUND with payload (composer / automation / Flow send after
      //    migration 035): render the buttons/list as they appear on the phone.
      //  - INBOUND tap (customer chose an option, sender_type='customer'):
      //    no payload; show the tapped option's title with a reply affordance
      //    so agents can tell it's a tap, not the customer typing.
      //  - OUTBOUND with NO payload (legacy bot/Flow sends from before
      //    migration 035 backfilled the column): show the body text plainly —
      //    it is our own message, NOT a customer tap.
      if (
        message.interactive_payload &&
        !isTemplateCtaPayload(message.interactive_payload)
      ) {
        return (
          <InteractivePreview
            payload={message.interactive_payload}
            className="[--foreground:var(--card-foreground)] [--muted-foreground:var(--card-foreground)] [--primary-text:#067a43]"
          />
        );
      }
      if (message.sender_type === "customer") {
        return (
          <div className="flex flex-col gap-0.5">
            <span className="inline-flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              <CornerDownLeft className="h-3 w-3" />
              {t("buttonReply")}
            </span>
            <FormattedBubbleText
              text={text}
              fallback={t("interactiveReply")}
            />
          </div>
        );
      }
      return (
        <FormattedBubbleText
          text={text}
          fallback={t("interactiveReply")}
        />
      );
    }

    default:
      return (
        <FormattedBubbleText text={text} fallback={t("unsupported")} />
      );
  }
}

export function MessageBubble({
  message,
  reply,
  reactions,
  currentUserId,
  onToggleReaction,
  onOpenMedia,
  onRetry,
  retrying = false,
}: MessageBubbleProps) {
  const t = useTranslations("Inbox.bubble");

  const isAgent = message.sender_type === "agent" || message.sender_type === "bot";
  const time = format(new Date(message.created_at), "HH:mm");
  const showRetry =
    isAgent && message.status === "failed" && typeof onRetry === "function";

  // Row alignment + width cap are owned by <MessageActions> so its hover
  // group matches the bubble's content area, not the full row.
  return (
    <div
      className={cn(
        "flex flex-col",
        isAgent ? "items-end" : "items-start",
      )}
    >
      <div
        className={cn(
          "relative rounded-2xl px-3 py-2",
          isAgent
            ? "rounded-br-md bg-primary text-primary-foreground [--primary-foreground:#fff] [--primary-text:#fff]"
            : "rounded-bl-md bg-muted text-foreground",
        )}
      >
        {reply && (
          <ReplyQuote
            authorLabel={reply.authorLabel}
            preview={reply.preview}
            onPrimary={isAgent}
          />
        )}
        <MessageContent message={message} t={t} onOpenMedia={onOpenMedia} />
        <div
          className={cn(
            "mt-1 flex items-center gap-1",
            isAgent ? "justify-end" : "justify-start",
          )}
        >
          {/* AI badge — only on replies the auto-reply bot generated
              (always outbound, so it sits on the primary fill). Lets
              agents tell an AI reply from their own / a Flow's at a
              glance. */}
          {message.ai_generated && (
            <span
              className="inline-flex items-center gap-0.5 rounded-full bg-primary-foreground/20 px-1.5 py-px text-[9px] font-semibold uppercase leading-none tracking-wide text-primary-foreground"
              title={t("aiBadgeTitle")}
            >
              <Sparkles className="h-2.5 w-2.5" />
              {t("aiBadge")}
            </span>
          )}
          <span
            className={cn(
              "text-[10px]",
              // Outbound timestamps use the same white as the message text.
              isAgent ? "text-primary-foreground" : "text-muted-foreground",
            )}
          >
            {time}
          </span>
          {isAgent && <StatusIcon status={message.status} />}
        </div>
        {isAgent &&
          message.status === "failed" &&
          message.error_message?.trim() && (
            <p
              className="mt-1 max-w-full text-[10px] leading-snug text-red-700/90"
              title={message.error_message}
            >
              {message.error_message}
            </p>
          )}
      </div>
      {showRetry && (
        <button
          type="button"
          disabled={retrying}
          onClick={() => onRetry?.(message.id)}
          className="mt-1.5 inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-foreground shadow-sm hover:bg-muted disabled:opacity-60"
        >
          {retrying ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <RefreshCw className="size-3.5" />
          )}
          {retrying ? t("retrying") : t("retry")}
        </button>
      )}
      {reactions && reactions.length > 0 && onToggleReaction && (
        <MessageReactions
          reactions={reactions}
          currentUserId={currentUserId}
          onToggle={onToggleReaction}
        />
      )}
    </div>
  );
}
