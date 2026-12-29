'use client';

import { useCallback, useEffect, useState, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Broadcast } from '@/types';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Radio, Plus, Loader2 } from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { canEditSettings } from '@/lib/auth/roles';
import { hasModule } from '@/lib/account-modules';
import { useCan } from '@/hooks/use-can';
import { GatedButton } from '@/components/ui/gated-button';
import { getBroadcastStatus } from '@/lib/broadcast-status';
import { useTranslations } from 'next-intl';

/**
 * Poll cadence while any broadcast is sending. Kept modest so we don't
 * pile onto the hot broadcasts row that the send loop updates.
 */
const POLL_INTERVAL_MS = 12_000;
const FETCH_TIMEOUT_MS = 12_000;
/** Cap the initial list so old campaigns do not download forever. */
const BROADCAST_LIST_PAGE_SIZE = 25;

const BROADCAST_LIST_SELECT =
  'id, name, template_name, total_recipients, delivered_count, read_count, sent_count, failed_count, replied_count, status, scheduled_at, created_at';

const ACTIVE_BROADCAST_STATUSES = ['sending', 'scheduled', 'paused'] as const;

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

function percent(numerator: number, denominator: number): number {
  if (!denominator) return 0;
  return Math.round((numerator / denominator) * 100);
}

function RateCell({
  value,
  total,
  color,
}: {
  value: number;
  total: number;
  /** Tailwind bg class for the fill, e.g. "bg-primary" */
  color: string;
}) {
  const pct = percent(value, total);
  return (
    <div className="flex items-center gap-2">
      <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">
        {pct}%
      </span>
      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-muted">
        <div
          className={`h-1.5 rounded-full ${color}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export default function BroadcastsPage() {
  const router = useRouter();
  const { account, accountRole } = useAuth();
  const showReports = accountRole && canEditSettings(accountRole) && hasModule(account?.enabled_modules, 'reports_usage');
  const t = useTranslations('Broadcasts.page');
  const tStatus = useTranslations('Broadcasts.status');
  const canCreate = useCan('send-messages');
  const [broadcasts, setBroadcasts] = useState<Broadcast[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Used to kick off polling only while something is actively sending.
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const broadcastsRef = useRef<Broadcast[]>([]);

  useEffect(() => {
    broadcastsRef.current = broadcasts;
  }, [broadcasts]);

  const fetchBroadcasts = useCallback(async (offset = 0, append = false) => {
    if (append) setLoadingMore(true);
    try {
      const supabase = createClient();
      const { data, error: fetchError } = await withTimeout(
        supabase
          .from('broadcasts')
          .select(BROADCAST_LIST_SELECT)
          .order('created_at', { ascending: false })
          .range(offset, offset + BROADCAST_LIST_PAGE_SIZE - 1),
        FETCH_TIMEOUT_MS,
        'Broadcast list timed out — DB is busy sending. Retry.',
      );

      if (fetchError) throw fetchError;
      const rows = (data ?? []) as Broadcast[];
      setHasMore(rows.length === BROADCAST_LIST_PAGE_SIZE);
      setBroadcasts((prev) => (append ? [...prev, ...rows] : rows));
      setError(null);
    } catch (err) {
      // Keep any rows we already have — never flash "No broadcasts yet"
      // just because the hot row was locked mid-send.
      setError(err instanceof Error ? err.message : t('errorLoad'));
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [t]);

  /** Refresh in-flight broadcasts only; merge into the list loaded on mount. */
  async function pollBroadcastUpdates() {
    try {
      const supabase = createClient();
      const current = broadcastsRef.current;
      const { data: active, error: activeError } = await withTimeout(
        supabase
          .from('broadcasts')
          .select(BROADCAST_LIST_SELECT)
          .in('status', [...ACTIVE_BROADCAST_STATUSES]),
        FETCH_TIMEOUT_MS,
      );

      if (activeError) throw activeError;

      const activeIds = new Set((active ?? []).map((r) => r.id));
      const finishedIds = current
        .filter(
          (b) =>
            (ACTIVE_BROADCAST_STATUSES as readonly string[]).includes(
              b.status,
            ) && !activeIds.has(b.id),
        )
        .map((b) => b.id);

      let finished: Broadcast[] = [];
      if (finishedIds.length > 0) {
        const { data, error: finishedError } = await withTimeout(
          supabase
            .from('broadcasts')
            .select(BROADCAST_LIST_SELECT)
            .in('id', finishedIds),
          FETCH_TIMEOUT_MS,
        );
        if (finishedError) throw finishedError;
        finished = (data ?? []) as Broadcast[];
      }

      const updates = [...(active ?? []), ...finished] as Broadcast[];
      if (updates.length === 0) return;

      setBroadcasts((prev) => {
        const byId = new Map(prev.map((b) => [b.id, b]));
        for (const row of updates) {
          byId.set(row.id, { ...byId.get(row.id), ...row } as Broadcast);
        }
        return [...byId.values()].sort((a, b) =>
          b.created_at.localeCompare(a.created_at),
        );
      });
    } catch (err) {
      console.error('[broadcasts] poll failed:', err);
    }
  }

  useEffect(() => {
    void fetchBroadcasts(0, false);
  }, [fetchBroadcasts]);

  const anySending = useMemo(
    () => broadcasts.some((b) => b.status === 'sending'),
    [broadcasts],
  );

  const anyScheduled = useMemo(
    () => broadcasts.some((b) => b.status === 'scheduled'),
    [broadcasts],
  );

  useEffect(() => {
    function startPolling() {
      if (pollTimer.current) return;
      pollTimer.current = setInterval(pollBroadcastUpdates, POLL_INTERVAL_MS);
    }
    function stopPolling() {
      if (!pollTimer.current) return;
      clearInterval(pollTimer.current);
      pollTimer.current = null;
    }

    // Pause polling while the tab is hidden — keeps Supabase cold when
    // the user is away, and ensures a fresh fetch the moment they
    // refocus so they don't see stale data on return.
    function handleVisibilityChange() {
      if (!anySending) return;
      if (document.visibilityState === 'hidden') {
        stopPolling();
      } else {
        pollBroadcastUpdates();
        startPolling();
      }
    }

    if (anySending && document.visibilityState === 'visible') {
      startPolling();
    } else if (anyScheduled && document.visibilityState === 'visible') {
      startPolling();
    } else {
      stopPolling();
    }
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      stopPolling();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [anySending, anyScheduled]);

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-primary-text" />
      </div>
    );
  }

  // Only treat as empty when load succeeded with zero rows — never when
  // a timeout wiped the first paint (that used to look like "no broadcasts").
  if (error && broadcasts.length === 0 && !loading) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-2">
        <p className="text-sm text-red-700">{error}</p>
        <Button
          variant="outline"
          onClick={() => {
            setLoading(true);
            setError(null);
            void fetchBroadcasts(0, false);
          }}
        >
          {t('retry')}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && broadcasts.length > 0 && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-900">
          {error}{' '}
          <button
            type="button"
            className="font-medium underline"
            onClick={() => {
              setError(null);
              void fetchBroadcasts(0, false);
            }}
          >
            {t('retry')}
          </button>
        </div>
      )}
      {/* Top indeterminate progress bar: only visible while a broadcast
          is mid-send. Pure CSS animation so no extra deps. */}
      {anySending && (
        <div
          role="progressbar"
          aria-label="Broadcast in progress"
          className="broadcast-indeterminate fixed inset-x-0 top-0 z-40 h-0.5 overflow-hidden bg-muted"
        >
          <div className="broadcast-indeterminate-bar h-0.5 bg-primary" />
          <style jsx>{`
            .broadcast-indeterminate-bar {
              width: 33%;
              transform: translateX(-100%);
              animation: broadcast-slide 1.6s cubic-bezier(0.4, 0, 0.2, 1)
                infinite;
            }
            @keyframes broadcast-slide {
              0% {
                transform: translateX(-100%);
              }
              100% {
                transform: translateX(400%);
              }
            }
          `}</style>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <h1 className="text-2xl font-bold text-foreground">{t('title')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('subtitle')}
          </p>
        </div>
        {showReports && (
          <Button variant="outline" onClick={() => router.push('/reports?tab=broadcasts')}>
            Reports
          </Button>
        )}
        <GatedButton
          canAct={canCreate}
          gateReason="create broadcasts"
          onClick={() => router.push('/broadcasts/new')}
          className="bg-primary text-primary-foreground hover:bg-primary/90"
        >
          <Plus className="h-4 w-4" />
          {t('newBroadcast')}
        </GatedButton>
      </div>

      {broadcasts.length === 0 ? (
        <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-border bg-card">
          <Radio className="mb-3 h-10 w-10 text-muted-foreground" />
          <p className="text-sm font-medium text-foreground">{t('noBroadcastsYet')}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {t('createFirst')}
          </p>
          <GatedButton
            canAct={canCreate}
            gateReason="create broadcasts"
            onClick={() => router.push('/broadcasts/new')}
            className="mt-4 bg-primary text-primary-foreground hover:bg-primary/90"
          >
            <Plus className="h-4 w-4" />
            {t('newBroadcast')}
          </GatedButton>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow className="border-border hover:bg-transparent">
                <TableHead className="text-muted-foreground">{t('table.name')}</TableHead>
                <TableHead className="hidden text-muted-foreground md:table-cell">{t('table.template')}</TableHead>
                <TableHead className="hidden text-right text-muted-foreground sm:table-cell">
                  {t('table.recipients')}
                </TableHead>
                <TableHead className="hidden text-muted-foreground lg:table-cell">{t('table.delivery')}</TableHead>
                <TableHead className="hidden text-muted-foreground lg:table-cell">{t('table.read')}</TableHead>
                <TableHead className="text-muted-foreground">{t('table.status')}</TableHead>
                <TableHead className="hidden text-muted-foreground sm:table-cell">{t('table.date')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {broadcasts.map((broadcast) => {
                const status = getBroadcastStatus(broadcast.status);
                return (
                  <TableRow
                    key={broadcast.id}
                    className="cursor-pointer border-border hover:bg-muted/50"
                    onClick={() => router.push(`/broadcasts/${broadcast.id}`)}
                  >
                    <TableCell className="font-medium text-foreground">
                      {broadcast.name}
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">
                      {broadcast.template_name}
                    </TableCell>
                    <TableCell className="hidden text-right text-muted-foreground tabular-nums sm:table-cell">
                      {broadcast.total_recipients}
                    </TableCell>
                    <TableCell className="hidden lg:table-cell">
                      <RateCell
                        value={broadcast.delivered_count}
                        total={broadcast.total_recipients}
                        color="bg-primary"
                      />
                    </TableCell>
                    <TableCell className="hidden lg:table-cell">
                      <RateCell
                        value={broadcast.read_count}
                        total={broadcast.total_recipients}
                        color="bg-blue-500"
                      />
                    </TableCell>
                    <TableCell>
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium ${status.classes}`}
                      >
                        {status.pulse && (
                          <span className="relative flex h-1.5 w-1.5">
                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-yellow-400 opacity-75" />
                            <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-yellow-400" />
                          </span>
                        )}
                        {tStatus(status.label)}
                      </span>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">
                      {broadcast.status === 'scheduled' && broadcast.scheduled_at
                        ? new Date(broadcast.scheduled_at).toLocaleString()
                        : new Date(broadcast.created_at).toLocaleDateString()}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          {hasMore && (
            <div className="flex justify-center border-t border-border p-3">
              <Button
                variant="outline"
                disabled={loadingMore}
                onClick={() =>
                  void fetchBroadcasts(broadcasts.length, true)
                }
              >
                {loadingMore ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  t('loadMore')
                )}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
