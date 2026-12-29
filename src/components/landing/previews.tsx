"use client";

import { useEffect, useRef } from "react";
import {
  ArrowRight,
  Check,
  CheckCheck,
  CircleDashed,
  Cpu,
  KanbanSquare,
  Radio,
  Sparkles,
  StickyNote,
  Tag,
  UsersRound,
} from "lucide-react";

/**
 * Stylized, product-faithful previews — one per story chapter. These
 * are impressionistic stand-ins for the real UI: no invented numbers,
 * no fake metrics; names and messages are generic. Each sits in the
 * double-bezel shell (machined outer tray + inner core) and tilts in
 * 3D toward the pointer on desktop; touch devices get a gentle
 * breathing float instead.
 */

/** Shared double-bezel shell with pointer tilt. */
function Bezel({
  children,
  label,
  className = "",
}: {
  children: React.ReactNode;
  label: string;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(pointer: coarse)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let raf = 0;
    const onMove = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      const px = (e.clientX - rect.left) / rect.width - 0.5;
      const py = (e.clientY - rect.top) / rect.height - 0.5;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        el.style.setProperty("--rx", `${(-py * 5).toFixed(2)}deg`);
        el.style.setProperty("--ry", `${(px * 7).toFixed(2)}deg`);
      });
    };
    const onLeave = () => {
      cancelAnimationFrame(raf);
      el.style.setProperty("--rx", "0deg");
      el.style.setProperty("--ry", "0deg");
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    return () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div className={`group/bezel [perspective:1200px] ${className}`}>
      <div
        ref={ref}
        role="img"
        aria-label={label}
        className="rounded-[2rem] bg-secondary p-1.5 ring-1 ring-border shadow-[0_30px_80px_-40px_rgb(20 44 65 / 0.28)] transition-all duration-700 ease-[cubic-bezier(0.32,0.72,0,1)] [transform:rotateX(var(--rx,0deg))_rotateY(var(--ry,0deg))] group-hover/bezel:ring-primary/40 group-hover/bezel:shadow-[0_40px_100px_-40px_rgb(20 44 65 / 0.34),0_0_60px_-20px_color-mix(in_oklab,var(--primary)_35%,transparent)]"
      >
        <div className="overflow-hidden rounded-[calc(2rem-0.375rem)] bg-white shadow-[inset_0_1px_1px_rgba(255,255,255,0.15)]">
          {children}
        </div>
      </div>
    </div>
  );
}

function PreviewHeader({ title, chip }: { title: string; chip?: string }) {
  return (
    <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
      <span className="text-[0.72rem] font-medium tracking-[0.14em] text-foreground/75 uppercase">
        {title}
      </span>
      {chip && (
        <span className="rounded-full bg-[color-mix(in_oklab,var(--primary)_18%,transparent)] px-2.5 py-0.5 text-[0.62rem] font-medium tracking-[0.18em] text-primary-text uppercase">
          {chip}
        </span>
      )}
    </div>
  );
}

/* ------------------------------- INBOX ------------------------------ */

const INBOX_ROWS = [
  { name: "Ayesha K.", msg: "Where is my order?", tag: "Orders", assignee: "AR", open: true },
  { name: "Marco D.", msg: "Invoice for last week please", tag: "Billing", assignee: "JT", open: false },
  { name: "Priya S.", msg: "Do you have this in size M?", tag: "Shop", assignee: "AR", open: true },
  { name: "Tom W.", msg: "Can I change the delivery date?", tag: "Delivery", assignee: "—", open: false },
];

function InboxPreview() {
  return (
    <Bezel label="Shared inbox preview: four customer chats with assignees, statuses and a private note">
      <PreviewHeader title="Shared inbox" chip="Team" />
      <div className="divide-y divide-border">
        {INBOX_ROWS.map((row) => (
          <div
            key={row.name}
            className="group/row flex items-center gap-3 px-5 py-3.5 transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-secondary"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_oklab,var(--primary)_22%,transparent)] text-[0.62rem] font-semibold text-primary-text transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover/row:scale-110">
              {row.name.split(" ").map((p) => p[0]).join("")}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span className="truncate text-[0.82rem] font-medium text-foreground/90">
                  {row.name}
                </span>
                <span className="rounded-full bg-secondary px-1.5 py-px text-[0.58rem] tracking-wide text-foreground/80 transition-colors duration-500 group-hover/row:bg-[color-mix(in_oklab,var(--primary)_18%,transparent)] group-hover/row:text-primary-text/90">
                  {row.tag}
                </span>
              </span>
              <span className="mt-0.5 block truncate text-[0.74rem] text-foreground/75 transition-colors duration-500 group-hover/row:text-foreground/80">
                {row.msg}
              </span>
            </span>
            <span className="hidden items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[0.6rem] text-foreground/80 transition-colors duration-500 group-hover/row:bg-secondary sm:flex">
              <UsersRound className="h-3 w-3" strokeWidth={1.25} />
              {row.assignee}
            </span>
            {row.open ? (
              <CircleDashed className="h-3.5 w-3.5 text-primary-text transition-transform duration-700 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover/row:rotate-180" strokeWidth={1.25} />
            ) : (
              <Check className="h-3.5 w-3.5 text-primary-text transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover/row:scale-125" strokeWidth={1.25} />
            )}
          </div>
        ))}
        <div className="flex items-center gap-2 px-5 py-3">
          <StickyNote className="h-3.5 w-3.5 text-primary-text" strokeWidth={1.25} />
          <span className="text-[0.72rem] italic text-foreground/75">
            Note: refund already issued — reply sent.
          </span>
        </div>
      </div>
    </Bezel>
  );
}

/* ----------------------------- PIPELINES ---------------------------- */

const COLUMNS = [
  {
    name: "New",
    cards: ["Bulk order — Riverside", "Reseller inquiry"],
  },
  {
    name: "Quote sent",
    cards: ["Cafe Delmar — 50 units"],
  },
  {
    name: "Won",
    cards: ["Follow-up — Friday"],
  },
] as const;

function PipelinePreview() {
  return (
    <Bezel label="Pipeline board preview: deal cards in columns, each linked to a chat">
      <PreviewHeader title="Pipeline" />
      <div className="grid grid-cols-3 gap-2.5 p-4">
        {COLUMNS.map((col, ci) => (
          <div key={col.name} className="rounded-xl bg-secondary p-2 ring-1 ring-border">
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="text-[0.64rem] font-medium tracking-[0.12em] text-foreground/80 uppercase">
                {col.name}
              </span>
              <span className="text-[0.6rem] text-foreground/65">{col.cards.length}</span>
            </div>
            <div className="space-y-2">
              {col.cards.map((card, i) => (
                <div
                  key={card}
                  className={`rounded-lg bg-white p-2 ring-1 ring-border transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] hover:-translate-y-0.5 hover:ring-primary/40 ${
                    ci === 1 && i === 0
                      ? "shadow-[0_0_0_1px_color-mix(in_oklab,var(--primary)_45%,transparent),0_8px_24px_-12px_color-mix(in_oklab,var(--primary)_60%,transparent)]"
                      : ""
                  }`}
                >
                  <p className="text-[0.7rem] leading-snug text-foreground/80">{card}</p>
                  <div className="mt-1.5 flex items-center gap-1.5 text-foreground/75 transition-colors duration-500 hover:text-primary-text">
                    <KanbanSquare className="h-3 w-3" strokeWidth={1.25} />
                    <span className="text-[0.58rem]">linked chat</span>
                  </div>
                </div>
              ))}
              {ci === 2 && (
                <div className="flex items-center gap-1.5 px-1 py-0.5">
                  <Tag className="h-3 w-3 text-foreground/65" strokeWidth={1.25} />
                  <span className="text-[0.58rem] text-foreground/65">imported from CSV</span>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </Bezel>
  );
}

/* ---------------------------- BROADCASTS ---------------------------- */

const RECIPIENTS = [
  { label: "Delivered", tone: "ok", width: "86%" },
  { label: "Read", tone: "accent", width: "61%" },
  { label: "Pending", tone: "wait", width: "13%" },
] as const;

function BroadcastPreview() {
  return (
    <Bezel label="Broadcast preview: an approved template being sent to many chats, with delivery and read status">
      <PreviewHeader title="Broadcast" chip="Template" />
      <div className="p-5">
        <div className="ml-auto max-w-[75%] rounded-2xl rounded-tr-md bg-[color-mix(in_oklab,var(--primary)_30%,transparent)] px-3.5 py-2.5 ring-1 ring-border">
          <p className="text-[0.76rem] leading-snug text-foreground">
            Hi {"{{1}}"}! Your order {"{{2}}"} has shipped — track it here:
            {" {{3}}"}
          </p>
          <p className="mt-1 text-right text-[0.58rem] tracking-wide text-foreground/70">
            approved template
          </p>
        </div>
        <div className="mt-5 flex items-center gap-2">
          <Radio className="h-3.5 w-3.5 animate-pulse text-primary-text" strokeWidth={1.25} />
          <span className="text-[0.7rem] tracking-[0.14em] text-foreground/80 uppercase">
            Sending to your audience
          </span>
        </div>
        <div className="mt-4 space-y-2.5">
          {RECIPIENTS.map((r, i) => (
            <div key={r.label} className="group/bar flex items-center gap-3">
              <span className="w-16 text-[0.66rem] text-foreground/80 transition-colors duration-500 group-hover/bar:text-foreground/90">{r.label}</span>
              <span className="h-1 flex-1 overflow-hidden rounded-full bg-secondary">
                <span
                  className={`bar-fill block h-full rounded-full ${
                    r.tone === "accent"
                      ? "bg-primary"
                      : r.tone === "ok"
                        ? "bg-primary"
                        : "bg-foreground/25"
                  }`}
                  style={{ width: r.width, "--bar-delay": `${0.3 + i * 0.18}s` } as React.CSSProperties}
                />
              </span>
              <span className="w-8 text-right text-[0.66rem] text-foreground/75">{r.width.replace("%", "")}</span>
            </div>
          ))}
        </div>
        <div className="mt-4 flex items-center gap-1.5 text-foreground/75">
          <CheckCheck className="h-3.5 w-3.5" strokeWidth={1.25} />
          <span className="text-[0.66rem]">Delivery and read receipts come back per contact.</span>
        </div>
      </div>
    </Bezel>
  );
}

/* ---------------------------- AUTOMATIONS --------------------------- */

function AutomationPreview() {
  const nodes = [
    { icon: Sparkles, label: "Keyword: “price”" },
    { icon: Cpu, label: "AI drafts a reply" },
    { icon: UsersRound, label: "Human takes over" },
  ] as const;

  return (
    <Bezel label="Automation preview: a no-code workflow from an inbound keyword to an AI draft to a human teammate">
      <PreviewHeader title="Automation" chip="Draft" />
      <div className="space-y-0 p-5">
        {nodes.map(({ icon: Icon, label }, i) => (
          <div key={label}>
            <div className="flex items-center gap-3 rounded-xl bg-secondary p-3 ring-1 ring-border">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_oklab,var(--primary)_18%,transparent)] text-primary-text">
                <Icon className="h-4 w-4" strokeWidth={1.25} />
              </span>
              <span className="text-[0.8rem] text-foreground/90">{label}</span>
            </div>
            {i < nodes.length - 1 && (
              <div className="connector-pulse ml-[1.95rem] flex h-6 w-px items-start bg-gradient-to-b from-primary/60 to-primary/15">
                <ArrowRight className="ml-[-5px] mt-5 h-3 w-3 rotate-90 text-primary-text/60" strokeWidth={1.25} />
              </div>
            )}
          </div>
        ))}
        <p className="mt-4 text-[0.68rem] leading-relaxed text-foreground/75">
          Uses your own OpenAI or Anthropic key. Auto-reply is optional — a
          human can take over any time.
        </p>
      </div>
    </Bezel>
  );
}

/* ------------------------------ EXPORT ------------------------------ */

export function ChapterPreview({ id }: { id: string }) {
  switch (id) {
    case "inbox":
      return <InboxPreview />;
    case "pipelines":
      return <PipelinePreview />;
    case "broadcasts":
      return <BroadcastPreview />;
    case "automations":
      return <AutomationPreview />;
    default:
      return null;
  }
}
