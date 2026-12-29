'use client';

import { Suspense, startTransition, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Broadcast, BroadcastRecipient, RecipientStatus } from '@/types';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  ArrowLeft,
  Loader2,
  Users,
  Send,
  CheckCheck,
  Eye,
  AlertCircle,
  MessageCircle,
  Filter,
  Download,
  ChevronDown,
  Trash2,
  RotateCcw,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  getBroadcastStatus,
  getRecipientStatus,
} from '@/lib/broadcast-status';
import { useTranslations } from 'next-intl';
import type { BroadcastErrorSummaryRow } from '@/lib/broadcasts/error-summary';
import type { BroadcastButtonTapRow } from '@/lib/broadcasts/button-taps';
import { FailedReasonSummary } from '@/components/broadcasts/failed-reason-summary';
import { ButtonTapSummary } from '@/components/broadcasts/button-tap-summary';
import { BroadcastRepliesPanel } from '@/components/broadcasts/broadcast-replies-panel';
import {
  buildBroadcastReplyRows,
  type BroadcastReplyRow,
} from '@/lib/broadcasts/replies';
import {
  nextSendWindowOpenAt,
  sendWindowFromBroadcast,
} from '@/lib/broadcasts/send-window';
import {
  RECIPIENT_PAGE_SIZE,
  type RecipientFilter,
  canResendRecipient,
  countResendableFailed,
  countResendablePending,
  fetchBroadcastButtonTapSummary,
  fetchBroadcastErrorSummary,
  fetchRecipientPage,
  fetchRepliedRecipientsPage,
} from '@/lib/broadcasts/recipients-query';
import { BroadcastSendWindowEditor } from '@/components/broadcasts/broadcast-send-window-editor';
import { cn } from '@/lib/utils';

function formatIstClock(date: Date): string {
  return date.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

/** Broadcast status timestamps: DD-MM-YYYY HH:mm:ss in IST. */
function formatBroadcastTimestamp(value: string | null | undefined): string {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';
  return `${get('day')}-${get('month')}-${get('year')} ${get('hour')}:${get('minute')}:${get('second')}`;
}

interface StatCardProps {
  label: string;
  value: number;
  total: number;
  icon: React.ReactNode;
  color: string;
  active?: boolean;
  expandable?: boolean;
  onClick?: () => void;
}

function StatCard({
  label,
  value,
  total,
  icon,
  color,
  active,
  expandable,
  onClick,
}: StatCardProps) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  const interactive = Boolean(onClick) && value > 0;
  const className = cn(
    'rounded-xl border border-border bg-card p-4 text-left transition-colors',
    interactive && 'hover:border-indigo-500/40 hover:bg-indigo-500/[0.04]',
    active && 'border-indigo-500/50 bg-indigo-500/10 ring-1 ring-indigo-500/30',
  );
  const body = (
    <>
      <div className="flex items-center justify-between">
        <div className={`flex h-8 w-8 items-center justify-center rounded-lg ${color}`}>
          {icon}
        </div>
        <span className="text-xs text-muted-foreground">
          {pct}%
          {expandable && interactive ? (
            <ChevronDown
              className={cn(
                'ml-1 inline h-3 w-3 transition-transform',
                active && 'rotate-180',
              )}
            />
          ) : null}
        </span>
      </div>
      <p className="mt-3 text-2xl font-bold text-foreground">{value.toLocaleString()}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </>
  );
  if (interactive) {
    return (
      <button type="button" onClick={onClick} className={className}>
        {body}
      </button>
    );
  }
  return <div className={className}>{body}</div>;
}

interface FunnelStep {
  label: string;
  value: number;
  color: string;
}

/**
 * Pure-CSS funnel chart: decreasing-width rounded bars.
 * Width is relative to the largest step (typically Sent) so we
 * always render a full bar at the top and proportional tails.
 */
function FunnelChart({ steps }: { steps: FunnelStep[] }) {
  const max = Math.max(...steps.map((s) => s.value), 1);
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <h3 className="mb-4 text-sm font-medium text-foreground">Funnel</h3>
      <div className="space-y-2">
        {steps.map((step) => {
          const pctOfMax = Math.max(5, Math.round((step.value / max) * 100));
          const pctOfSent =
            steps[0].value > 0
              ? Math.round((step.value / steps[0].value) * 100)
              : 0;
          return (
            <div key={step.label} className="flex items-center gap-3">
              <span className="w-20 shrink-0 text-xs text-muted-foreground">
                {step.label}
              </span>
              <div className="relative h-7 flex-1 rounded-full bg-muted">
                <div
                  className={`h-7 rounded-full ${step.color} transition-[width] duration-500`}
                  style={{ width: `${pctOfMax}%` }}
                />
                <span className="absolute inset-0 flex items-center px-3 text-xs font-medium text-foreground">
                  {step.value.toLocaleString()}
                  <span className="ml-2 text-muted-foreground/80">
                    ({pctOfSent}%)
                  </span>
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const RECIPIENT_STATUSES: readonly RecipientStatus[] = [
  'pending',
  'sent',
  'delivered',
  'read',
  'replied',
  'failed',
];

/** Avoid infinite "Loading…" while the send loop holds row locks. */
const FETCH_TIMEOUT_MS = 12_000;

function withTimeout<T>(
  promise: PromiseLike<T>,
  ms: number,
  message = 'Request timed out',
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    Promise.resolve(promise).then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export default function BroadcastDetailPage() {
  return (
    <Suspense fallback={null}>
      <BroadcastDetail />
    </Suspense>
  );
}

function BroadcastDetail() {
  const query = useSearchParams();
  const failedOnly = query.get('status') === 'failed';
  const code = query.get('error') ?? '';
  const initialCode = failedOnly && /^(other|[0-9]{5,6})$/.test(code) ? code : null;
  const params = useParams();
  const router = useRouter();
  const t = useTranslations('Broadcasts.detail');
  const tStatus = useTranslations('Broadcasts.status');
  const broadcastId = params.id as string;

  const [broadcast, setBroadcast] = useState<Broadcast | null>(null);
  /** Current server page only — never the full recipient set. */
  const [recipients, setRecipients] = useState<BroadcastRecipient[]>([]);
  const [filteredTotal, setFilteredTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [recipientsLoading, setRecipientsLoading] = useState(true);
  const [recipientsError, setRecipientsError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<RecipientFilter>(failedOnly ? 'failed' : 'all');
  const [repliesOpen, setRepliesOpen] = useState(false);
  const [repliesLoading, setRepliesLoading] = useState(false);
  const [repliesError, setRepliesError] = useState<string | null>(null);
  const [replyRows, setReplyRows] = useState<BroadcastReplyRow[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [deliveryBusy, setDeliveryBusy] = useState(false);
  const [selectedRecipients, setSelectedRecipients] = useState<Set<string>>(new Set());
  const [errorCodeFilter, setErrorCodeFilter] = useState<string | null>(initialCode);
  const [buttonFilter, setButtonFilter] = useState<string | null>(null);
  const [recipientPage, setRecipientPage] = useState(0);
  const [failedErrorSummary, setFailedErrorSummary] = useState<
    BroadcastErrorSummaryRow[]
  >([]);
  const [buttonTapSummary, setButtonTapSummary] = useState<
    BroadcastButtonTapRow[]
  >([]);
  const [pendingResendCount, setPendingResendCount] = useState(0);
  const [retryFailedCount, setRetryFailedCount] = useState(0);

  async function fetchBroadcast() {
    const supabase = createClient();
    const { data: bc, error: bcError } = await withTimeout(
      supabase.from('broadcasts').select('*').eq('id', broadcastId).single(),
      FETCH_TIMEOUT_MS,
      'Broadcast details timed out — DB is busy sending. Retry.',
    );
    if (bcError) throw bcError;
    setBroadcast(bc);
    return bc as Broadcast;
  }

  async function fetchSummaries() {
    const supabase = createClient();
    const [errors, taps, pending, failed] = await Promise.all([
      withTimeout(
        fetchBroadcastErrorSummary(supabase, broadcastId),
        FETCH_TIMEOUT_MS,
      ).catch(() => [] as BroadcastErrorSummaryRow[]),
      withTimeout(
        fetchBroadcastButtonTapSummary(supabase, broadcastId),
        FETCH_TIMEOUT_MS,
      ).catch(() => [] as BroadcastButtonTapRow[]),
      withTimeout(
        countResendablePending(supabase, broadcastId),
        FETCH_TIMEOUT_MS,
      ).catch(() => 0),
      withTimeout(
        countResendableFailed(supabase, broadcastId, errorCodeFilter),
        FETCH_TIMEOUT_MS,
      ).catch((err) => {
        console.error('[broadcasts] retry count failed:', err);
        return 0;
      }),
    ]);
    startTransition(() => {
      setFailedErrorSummary(errors);
      setButtonTapSummary(taps);
      setPendingResendCount(pending);
      setRetryFailedCount(failed);
    });
  }

  async function fetchRecipientsPage(page = recipientPage) {
    const supabase = createClient();
    try {
      const { rows, total } = await withTimeout(
        fetchRecipientPage(supabase, broadcastId, {
          page,
          statusFilter,
          errorCodeFilter,
          buttonFilter,
        }),
        FETCH_TIMEOUT_MS,
        'Recipients timed out — try again in a moment.',
      );
      startTransition(() => {
        setRecipients(rows);
        setFilteredTotal(total);
        setRecipientsError(null);
      });
    } catch (err) {
      setRecipientsError(
        err instanceof Error ? err.message : 'Recipients failed to load',
      );
      throw err;
    }
  }

  /** Refresh stats + current recipient page without locking action buttons. */
  function refreshInBackground() {
    void fetchBroadcast().catch(() => undefined);
    void fetchSummaries().catch(() => undefined);
    setRecipientsLoading(true);
    void fetchRecipientsPage(recipientPage)
      .catch(() => undefined)
      .finally(() => setRecipientsLoading(false));
  }

  async function fetchData() {
    try {
      // Paint the header as soon as the broadcast row lands; do not wait
      // on recipient/summary queries (those contend with the send loop).
      await fetchBroadcast();
      setError(null);
      setLoading(false);
      setRecipientsLoading(true);
      void Promise.all([
        fetchRecipientsPage(0).catch(() => undefined),
        fetchSummaries().catch(() => undefined),
      ]).finally(() => setRecipientsLoading(false));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('notFound'));
      setLoading(false);
      setRecipientsLoading(false);
    }
  }

  useEffect(() => {
    setLoading(true);
    setRecipientsLoading(true);
    setRecipientPage(0);
    void fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [broadcastId]);

  // Reload the visible page whenever filters / page change.
  useEffect(() => {
    if (loading) return;
    setRecipientsLoading(true);
    void fetchRecipientsPage(recipientPage)
      .catch(() => undefined)
      .finally(() => setRecipientsLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipientPage, statusFilter, errorCodeFilter, buttonFilter]);

  useEffect(() => {
    if (loading) return;
    void withTimeout(
      countResendableFailed(createClient(), broadcastId, errorCodeFilter),
      FETCH_TIMEOUT_MS,
    )
      .then(setRetryFailedCount)
      .catch((err) => {
        console.error('[broadcasts] retry count failed:', err);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [errorCodeFilter, broadcastId]);

  // While sending: light polling so we do not pile onto locked rows.
  // Pause while the tab is hidden — same pattern as the broadcasts list.
  useEffect(() => {
    if (broadcast?.status !== 'sending' && !retrying) return;
    let statsInFlight = false;
    let recipientsInFlight = false;
    let cancelled = false;

    const whenVisible = (fn: () => void) => {
      if (cancelled || document.hidden) return;
      fn();
    };

    const statsTimer = setInterval(() => {
      whenVisible(() => {
        if (statsInFlight) return;
        statsInFlight = true;
        void fetchBroadcast()
          .catch(() => undefined)
          .finally(() => {
            statsInFlight = false;
          });
      });
    }, 10_000);
    const summariesTimer = setInterval(() => {
      whenVisible(() => {
        void fetchSummaries().catch(() => undefined);
      });
    }, 45_000);
    const recipientsTimer = setInterval(() => {
      whenVisible(() => {
        if (recipientsInFlight) return;
        recipientsInFlight = true;
        void fetchRecipientsPage(recipientPage)
          .catch(() => undefined)
          .finally(() => {
            recipientsInFlight = false;
          });
      });
    }, 30_000);

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      void fetchBroadcast().catch(() => undefined);
      void fetchSummaries().catch(() => undefined);
      void fetchRecipientsPage(recipientPage).catch(() => undefined);
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      clearInterval(statsTimer);
      clearInterval(summariesTimer);
      clearInterval(recipientsTimer);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [broadcast?.status, broadcastId, retrying, recipientPage]);

  const buttonTapTotal = useMemo(
    () => buttonTapSummary.reduce((sum, row) => sum + row.count, 0),
    [buttonTapSummary],
  );

  async function loadReplyRows() {
    setRepliesLoading(true);
    setRepliesError(null);
    try {
      const supabase = createClient();
      const replied = await fetchRepliedRecipientsPage(supabase, broadcastId);
      if (replied.length === 0) {
        setReplyRows([]);
        return;
      }

      const contactIds = [
        ...new Set(
          replied
            .map((r) => r.contact_id)
            .filter((id): id is string => Boolean(id)),
        ),
      ];

      if (contactIds.length === 0) {
        setReplyRows(
          buildBroadcastReplyRows({
            recipients: replied,
            conversations: [],
            messages: [],
          }),
        );
        return;
      }

      // Chunk contact_id IN filters to stay under URL limits.
      const conversations: { id: string; contact_id: string }[] = [];
      for (let i = 0; i < contactIds.length; i += 100) {
        const chunk = contactIds.slice(i, i + 100);
        const { data, error: convErr } = await supabase
          .from('conversations')
          .select('id, contact_id')
          .in('contact_id', chunk);
        if (convErr) throw convErr;
        conversations.push(...((data ?? []) as { id: string; contact_id: string }[]));
      }

      const convIds = conversations.map((c) => c.id);
      const messages: {
        id: string;
        conversation_id: string;
        content_text?: string | null;
        content_type?: string | null;
        interactive_reply_id?: string | null;
        created_at: string;
        sender_type: string;
      }[] = [];

      if (convIds.length > 0) {
        const earliestSent = replied.reduce((min, r) => {
          const ts = r.sent_at ?? r.replied_at;
          if (!ts) return min;
          return !min || ts < min ? ts : min;
        }, null as string | null);
        const lowerBound = earliestSent
          ? new Date(Date.parse(earliestSent) - 60_000).toISOString()
          : undefined;

        for (let i = 0; i < convIds.length; i += 100) {
          const chunk = convIds.slice(i, i + 100);
          let query = supabase
            .from('messages')
            .select(
              'id, conversation_id, content_text, content_type, interactive_reply_id, created_at, sender_type',
            )
            .in('conversation_id', chunk)
            .eq('sender_type', 'customer')
            .order('created_at', { ascending: true })
            .limit(500);

          if (lowerBound) {
            query = query.gte('created_at', lowerBound);
          }

          const { data: msgs, error: msgErr } = await query;
          if (msgErr) throw msgErr;
          messages.push(...(msgs ?? []));
        }
      }

      setReplyRows(
        buildBroadcastReplyRows({
          recipients: replied,
          conversations,
          messages,
        }),
      );
    } catch (err) {
      setRepliesError(
        err instanceof Error ? err.message : t('replies.loadFailed'),
      );
      setReplyRows([]);
    } finally {
      setRepliesLoading(false);
    }
  }

  async function handleToggleReplies() {
    const next = !repliesOpen;
    setRepliesOpen(next);
    if (next) {
      setStatusFilter('replied');
      setErrorCodeFilter(null);
      setButtonFilter(null);
      setRecipientPage(0);
      await loadReplyRows();
      requestAnimationFrame(() => {
        document
          .getElementById('broadcast-replies-panel')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }

  useEffect(() => {
    setRecipientPage(0);
  }, [statusFilter, errorCodeFilter, buttonFilter]);

  const recipientPageCount = Math.max(
    1,
    Math.ceil(filteredTotal / RECIPIENT_PAGE_SIZE),
  );
  const safeRecipientPage = Math.min(recipientPage, recipientPageCount - 1);
  const pagedRecipients = recipients;

  async function handleExport() {
    if (!broadcast) return;
    setExporting(true);
    toast.message(t('exportPreparing'));
    try {
      const start = await fetch(`/api/broadcasts/${broadcastId}/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          statusFilter,
          errorCodeFilter,
          buttonFilter,
        }),
      });
      const started = await start.json().catch(() => null);
      if (!start.ok) {
        throw new Error(started?.error || t('exportFailed'));
      }
      const jobId = started?.jobId as string;
      if (!jobId) throw new Error(t('exportFailed'));

      const deadline = Date.now() + 4 * 60_000;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 1500));
        const poll = await fetch(
          `/api/broadcasts/${broadcastId}/export?jobId=${encodeURIComponent(jobId)}`,
        );
        const status = await poll.json().catch(() => null);
        if (!poll.ok) {
          throw new Error(status?.error || t('exportFailed'));
        }
        if (status?.status === 'failed') {
          throw new Error(status?.error || t('exportFailed'));
        }
        if (status?.status === 'ready' && status?.downloadUrl) {
          const a = document.createElement('a');
          a.href = status.downloadUrl as string;
          a.download = (status.fileName as string) || 'broadcast-export.csv';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          toast.success(t('exportReady'));
          return;
        }
      }
      throw new Error(t('exportTimeout'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('exportFailed'));
    } finally {
      setExporting(false);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    const supabase = createClient();
    // broadcast_recipients cascades on broadcasts.id (migration 001), so a
    // single delete is sufficient — the aggregate trigger in migration 003
    // is defined on broadcast_recipients but fires only on its own row
    // changes, not on a cascaded drop of the parent row.
    const { error: delErr } = await supabase
      .from('broadcasts')
      .delete()
      .eq('id', broadcastId);
    setDeleting(false);
    if (delErr) {
      toast.error(t('toastFailedDelete', { error: delErr.message }));
      return;
    }
    toast.success(t('toastDeleted'));
    router.push('/broadcasts');
  }

  const selectedForResend = recipients.filter(
    (recipient) =>
      selectedRecipients.has(recipient.id) && canResendRecipient(recipient),
  );
  const canResend =
    broadcast?.status === 'stopped' ||
    broadcast?.status === 'sent' ||
    broadcast?.status === 'failed' ||
    broadcast?.status === 'paused';
  const canEditSendWindow =
    broadcast?.status === 'stopped' ||
    broadcast?.status === 'sent' ||
    broadcast?.status === 'failed' ||
    broadcast?.status === 'paused' ||
    broadcast?.status === 'draft' ||
    broadcast?.status === 'scheduled';
  const actionBusy = deliveryBusy || retrying;

  async function handleDelivery(action: 'stop' | 'resend' | 'resend-pending', recipientIds?: string[]) {
    setDeliveryBusy(true);
    try {
      const response = await fetch(`/api/broadcasts/${broadcastId}/delivery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, recipientIds }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || t('deliveryActionFailed'));
      setSelectedRecipients(new Set());
      if (result?.paused) {
        setBroadcast((prev) => (prev ? { ...prev, status: 'paused' } : prev));
        const resumeAt = nextSendWindowOpenAt(
          new Date(),
          sendWindowFromBroadcast(broadcast ?? {}),
        );
        toast.success(
          t('deliveryPausedForWindow', {
            time: resumeAt
              ? formatIstClock(resumeAt)
              : String(broadcast?.send_window_start ?? '09:00').slice(0, 5),
          }),
        );
      } else if (action === 'stop') {
        setBroadcast((prev) => (prev ? { ...prev, status: 'stopped' } : prev));
        toast.success(t('broadcastStopped'));
      } else {
        setBroadcast((prev) => (prev ? { ...prev, status: 'sending' } : prev));
        toast.success(t('resendStarted'));
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('deliveryActionFailed'));
    } finally {
      // Release buttons immediately — do not wait on a full recipient reload.
      setDeliveryBusy(false);
      refreshInBackground();
    }
  }

  async function handleRetryFailed() {
    if (!broadcast || retryFailedCount === 0) return;
    setRetrying(true);
    try {
      const res = await fetch(`/api/broadcasts/${broadcastId}/retry-failed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          errorCodeFilter ? { errorCode: errorCodeFilter } : {},
        ),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Retry failed');
      }
      setBroadcast((prev) => (prev ? { ...prev, status: 'sending' } : prev));
      toast.success(t('toastRetryStarted', { count: data.queued ?? retryFailedCount }));
    } catch (err) {
      toast.error(
        t('toastRetryFailed', {
          error: err instanceof Error ? err.message : 'Unknown error',
        }),
      );
    } finally {
      setRetrying(false);
      refreshInBackground();
    }
  }

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary-text" />
      </div>
    );
  }

  if (error || !broadcast) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-2">
        <p className="text-sm text-red-700">{error ?? t('notFound')}</p>
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={() => {
              setError(null);
              setLoading(true);
              void fetchData();
            }}
          >
            {t('retry')}
          </Button>
          <Button variant="outline" onClick={() => router.push('/broadcasts')}>
            {t('backToBroadcasts')}
          </Button>
        </div>
      </div>
    );
  }

  const status = getBroadcastStatus(broadcast.status);

  const funnelSteps: FunnelStep[] = [
    { label: t('stats.sent'), value: broadcast.sent_count, color: 'bg-primary' },
    { label: t('stats.delivered'), value: broadcast.delivered_count, color: 'bg-teal-500' },
    { label: t('stats.read'), value: broadcast.read_count, color: 'bg-blue-500' },
    { label: t('stats.replied'), value: broadcast.replied_count, color: 'bg-indigo-500' },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-4">
          <Button
            variant="outline"
            size="icon"
            onClick={() => router.push('/broadcasts')}
            className="border-border"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold text-foreground">{broadcast.name}</h1>
              <span
                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${status.classes}`}
              >
                {tStatus(status.label)}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
              <span>{t('template', { name: broadcast.template_name })}</span>
              <span>-</span>
              <span>
                {t('createdAt', {
                  date: formatBroadcastTimestamp(broadcast.created_at),
                })}
              </span>
              {broadcast.status === 'scheduled' && broadcast.scheduled_at && (
                <>
                  <span>-</span>
                  <span>
                    {t('scheduledAt', {
                      date: formatBroadcastTimestamp(broadcast.scheduled_at),
                    })}
                  </span>
                </>
              )}
              {broadcast.send_window_enabled &&
                broadcast.send_window_start &&
                broadcast.send_window_end && (
                  <>
                    <span>-</span>
                    <span>
                      {t('sendWindow.activeSummary', {
                        start: String(broadcast.send_window_start).slice(0, 5),
                        end: String(broadcast.send_window_end).slice(0, 5),
                      })}
                    </span>
                  </>
                )}
              {broadcast.status === 'paused' && (
                <>
                  <span>-</span>
                  <span>
                    {t('sendWindow.resumesAt', {
                      time: formatIstClock(
                        nextSendWindowOpenAt(
                          new Date(),
                          sendWindowFromBroadcast(broadcast),
                        ) ?? new Date(),
                      ),
                    })}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(broadcast.status === 'sending' || broadcast.status === 'paused') && (
            <Button variant="destructive" size="sm" disabled={deliveryBusy}
              onClick={() => void handleDelivery('stop')}>
              {t('stopBroadcast')}
            </Button>
          )}
          {canResend && pendingResendCount > 0 && (
            <Button variant="outline" size="sm" disabled={actionBusy}
              onClick={() => void handleDelivery('resend-pending')}>
              {t('resendPending', { count: pendingResendCount })}
            </Button>
          )}
          {canResend && selectedForResend.length > 0 && (
            <Button size="sm" disabled={actionBusy}
              onClick={() => void handleDelivery('resend', selectedForResend.map(({ id }) => id))}>
              {t('resendSelectedRecipients', { count: selectedForResend.length })}
            </Button>
          )}
          {broadcast.failed_count > 0 &&
            broadcast.status !== 'sending' &&
            broadcast.status !== 'scheduled' && (
              <Button
                variant="outline"
                size="sm"
                disabled={actionBusy || retryFailedCount === 0}
                onClick={() => void handleRetryFailed()}
                title={
                  errorCodeFilter
                    ? t('retryFailedFilteredHint', {
                        count: retryFailedCount,
                        code:
                          errorCodeFilter === 'other'
                            ? t('failedReasons.otherCode')
                            : `#${errorCodeFilter}`,
                      })
                    : t('retryFailedHint')
                }
                className="border-border text-muted-foreground"
              >
                {retrying ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="h-3.5 w-3.5" />
                )}
                {retrying
                  ? t('retrying')
                  : errorCodeFilter
                    ? t('retryFailedFiltered', { count: retryFailedCount })
                    : t('retryFailedAll', { count: retryFailedCount })}
              </Button>
            )}

        {/* Delete — inline-confirm pattern matches the pipeline-settings
            "Delete Pipeline" flow. Mid-send broadcasts can't be deleted
            because orphaning in-flight Meta messages would leave the
            funnel inconsistent. */}
        {confirmDelete ? (
          <div className="flex items-center gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-sm">
            <span className="text-red-700">{t('deletePrompt')}</span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setConfirmDelete(false)}
              disabled={deleting}
              className="h-7 border-border bg-transparent text-muted-foreground hover:bg-muted"
            >
              {t('cancel')}
            </Button>
            <Button
              size="sm"
              onClick={handleDelete}
              disabled={deleting}
              className="h-7 bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
            >
              {deleting ? t('deleting') : t('confirm')}
            </Button>
          </div>
        ) : (
          <Button
            variant="outline"
            size="sm"
            disabled={broadcast.status === 'sending'}
            onClick={() => setConfirmDelete(true)}
            title={
              broadcast.status === 'sending'
                ? t('cannotDeleteSending')
                : t('deleteHover')
            }
            className="border-red-500/30 bg-transparent text-red-700 hover:bg-red-500/10 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t('delete')}
          </Button>
        )}
        </div>
      </div>

      {canEditSendWindow && (
        <BroadcastSendWindowEditor
          broadcastId={broadcastId}
          enabled={Boolean(broadcast.send_window_enabled)}
          start={broadcast.send_window_start}
          end={broadcast.send_window_end}
          disabled={actionBusy}
          onSaved={(saved) => {
            // Avoid a full recipient refetch (~10k rows) after a tiny window save.
            startTransition(() => {
              setBroadcast((prev) => (prev ? { ...prev, ...saved } : prev));
            });
          }}
        />
      )}

      {/* Stats — 6 cards: Total / Sent / Delivered / Read / Replied / Failed */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <StatCard
          label={t('stats.totalRecipients')}
          value={broadcast.total_recipients}
          total={broadcast.total_recipients}
          icon={<Users className="h-4 w-4" />}
          color="bg-muted text-muted-foreground"
        />
        <StatCard
          label={t('stats.sent')}
          value={broadcast.sent_count}
          total={broadcast.total_recipients}
          icon={<Send className="h-4 w-4" />}
          color="bg-primary/10 text-primary-text"
        />
        <StatCard
          label={t('stats.delivered')}
          value={broadcast.delivered_count}
          total={broadcast.total_recipients}
          icon={<CheckCheck className="h-4 w-4" />}
          color="bg-teal-500/10 text-teal-700"
        />
        <StatCard
          label={t('stats.read')}
          value={broadcast.read_count}
          total={broadcast.total_recipients}
          icon={<Eye className="h-4 w-4" />}
          color="bg-blue-500/10 text-blue-700"
        />
        <StatCard
          label={t('stats.replied')}
          value={broadcast.replied_count}
          total={broadcast.total_recipients}
          icon={<MessageCircle className="h-4 w-4" />}
          color="bg-indigo-500/10 text-indigo-700"
          expandable
          active={repliesOpen}
          onClick={() => void handleToggleReplies()}
        />
        <StatCard
          label={t('stats.failed')}
          value={broadcast.failed_count}
          total={broadcast.total_recipients}
          icon={<AlertCircle className="h-4 w-4" />}
          color="bg-red-500/10 text-red-700"
        />
      </div>

      {repliesOpen ? (
        <BroadcastRepliesPanel
          rows={replyRows}
          loading={repliesLoading}
          error={repliesError}
          repliedTotal={broadcast.replied_count}
        />
      ) : null}

      {broadcast.failed_count > 0 && failedErrorSummary.length > 0 && (
        <FailedReasonSummary
          rows={failedErrorSummary}
          failedTotal={broadcast.failed_count}
          activeCode={errorCodeFilter}
          onSelectCode={(code) => {
            setStatusFilter('failed');
            setErrorCodeFilter(code);
            setRecipientPage(0);
          }}
          onClearFilter={() => {
            setErrorCodeFilter(null);
            setStatusFilter('all');
          }}
        />
      )}

      <ButtonTapSummary
        rows={buttonTapSummary}
        tappedTotal={buttonTapTotal}
        recipientTotal={broadcast.total_recipients}
        activeButton={buttonFilter}
        onSelectButton={(button) => {
          setButtonFilter(button);
          setRecipientPage(0);
        }}
        onClearFilter={() => setButtonFilter(null)}
      />

      <FunnelChart steps={funnelSteps} />

      {/* Recipients Table */}
      <div
        id="broadcast-recipients-table"
        className="rounded-xl border border-border bg-card"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <h2 className="text-sm font-medium text-foreground">
            {statusFilter !== 'all' || errorCodeFilter || buttonFilter
              ? t('recipientsHeader', {
                  filtered: filteredTotal,
                  total: broadcast.total_recipients,
                })
              : t('recipientsHeaderAll', { total: broadcast.total_recipients })}
          </h2>
          <div className="flex items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="outline"
                    size="sm"
                    className="border-border text-muted-foreground hover:bg-muted"
                  />
                }
              >
                <Filter className="h-3.5 w-3.5" />
                {statusFilter === 'all'
                  ? t('allStatuses')
                  : statusFilter === 'undelivered'
                    ? t('filterUndelivered')
                    : tStatus(getRecipientStatus(statusFilter).label)}
                <ChevronDown className="h-3 w-3" />
              </DropdownMenuTrigger>
              <DropdownMenuContent className="border-border bg-popover">
                <DropdownMenuItem
                  onClick={() => {
                    setErrorCodeFilter(null);
                    setStatusFilter('all');
                  }}
                  className={
                    statusFilter === 'all' ? 'text-primary-text' : 'text-popover-foreground'
                  }
                >
                  {t('allStatuses')}
                </DropdownMenuItem>
                {RECIPIENT_STATUSES.map((s) => (
                  <DropdownMenuItem
                    key={s}
                    onClick={() => {
                      setErrorCodeFilter(null);
                      setStatusFilter(s);
                    }}
                    className={
                      statusFilter === s
                        ? 'text-primary-text'
                        : 'text-popover-foreground'
                    }
                  >
                    {tStatus(getRecipientStatus(s).label)}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuItem
                  onClick={() => {
                    setErrorCodeFilter(null);
                    setStatusFilter('undelivered');
                  }}
                  className={
                    statusFilter === 'undelivered'
                      ? 'text-primary-text'
                      : 'text-popover-foreground'
                  }
                >
                  {t('filterUndelivered')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleExport()}
              disabled={filteredTotal === 0 || exporting}
              className="border-border text-muted-foreground hover:bg-muted"
            >
              {exporting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              {t('exportCsv')}
            </Button>
          </div>
        </div>

        {recipientsLoading && recipients.length === 0 ? (
          <div className="flex h-32 items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t('loadingRecipients')}
          </div>
        ) : recipientsError && recipients.length === 0 ? (
          <div className="flex h-32 flex-col items-center justify-center gap-2">
            <p className="text-sm text-red-700">{recipientsError}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setRecipientsLoading(true);
                void fetchRecipientsPage(recipientPage)
                  .catch(() => undefined)
                  .finally(() => setRecipientsLoading(false));
              }}
            >
              {t('retry')}
            </Button>
          </div>
        ) : filteredTotal === 0 ? (
          <div className="flex h-32 items-center justify-center">
            <p className="text-sm text-muted-foreground">
              {broadcast.total_recipients === 0
                ? t('noRecipients')
                : t('noRecipientsFilter')}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-border hover:bg-transparent">
                  {canResend && <TableHead className="w-10" />}
                  <TableHead className="text-muted-foreground">{t('table.contact')}</TableHead>
                  <TableHead className="text-muted-foreground">{t('table.phone')}</TableHead>
                  <TableHead className="text-muted-foreground">{t('table.status')}</TableHead>
                  <TableHead className="text-muted-foreground">{t('table.sent')}</TableHead>
                  <TableHead className="text-muted-foreground">{t('table.delivered')}</TableHead>
                  <TableHead className="text-muted-foreground">{t('table.read')}</TableHead>
                  <TableHead className="text-muted-foreground">{t('table.button')}</TableHead>
                  <TableHead className="text-muted-foreground">{t('table.error')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pagedRecipients.map((recipient) => {
                  const rStatus = getRecipientStatus(recipient.status);
                  return (
                    <TableRow key={recipient.id} className="border-border">
                      {canResend && (
                        <TableCell>
                          {canResendRecipient(recipient) && (
                            <Checkbox
                              aria-label={t('selectRecipient', {
                                name: recipient.contact?.name || recipient.contact?.phone || 'Unknown',
                              })}
                              checked={selectedRecipients.has(recipient.id)}
                              disabled={actionBusy}
                              onCheckedChange={(checked) => setSelectedRecipients((current) => {
                                const selection = new Set(current);
                                if (checked === true) selection.add(recipient.id);
                                else selection.delete(recipient.id);
                                return selection;
                              })}
                            />
                          )}
                        </TableCell>
                      )}
                      <TableCell className="font-medium text-foreground">
                        {recipient.contact?.name ?? 'Unknown'}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {recipient.contact?.phone ?? '-'}
                      </TableCell>
                      <TableCell>
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${rStatus.classes}`}
                        >
                          {tStatus(rStatus.label)}
                        </span>
                      </TableCell>
                      <TableCell className="text-muted-foreground tabular-nums">
                        {formatBroadcastTimestamp(recipient.sent_at)}
                      </TableCell>
                      <TableCell className="text-muted-foreground tabular-nums">
                        {formatBroadcastTimestamp(recipient.delivered_at)}
                      </TableCell>
                      <TableCell className="text-muted-foreground tabular-nums">
                        {formatBroadcastTimestamp(recipient.read_at)}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {recipient.tapped_button?.trim()
                          ? recipient.tapped_button
                          : '-'}
                      </TableCell>
                      <TableCell className="max-w-xs truncate text-xs text-red-700">
                        {recipient.error_message ?? (recipient.send_claimed ? t('unconfirmedSend') : '-')}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            {filteredTotal > RECIPIENT_PAGE_SIZE && (
              <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3">
                <p className="text-xs text-muted-foreground">
                  {t('recipientsPage', {
                    page: safeRecipientPage + 1,
                    pages: recipientPageCount,
                    shown: pagedRecipients.length,
                    filtered: filteredTotal,
                  })}
                </p>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={safeRecipientPage <= 0 || recipientsLoading}
                    onClick={() => setRecipientPage((p) => Math.max(0, p - 1))}
                  >
                    {t('prevPage')}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={
                      safeRecipientPage >= recipientPageCount - 1 ||
                      recipientsLoading
                    }
                    onClick={() =>
                      setRecipientPage((p) =>
                        Math.min(recipientPageCount - 1, p + 1),
                      )
                    }
                  >
                    {t('nextPage')}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
