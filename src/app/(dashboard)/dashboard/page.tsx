'use client';

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';

import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { useRealtime } from '@/hooks/use-realtime';
import { Button } from '@/components/ui/button';
import { Send, ShoppingBag } from 'lucide-react';
import { hasModule } from '@/lib/account-modules';
import { formatCurrency } from '@/lib/currency';
import dynamic from 'next/dynamic';
import { daysAgoStart } from '@/lib/dashboard/date-utils';
import {
  loadActivity,
  loadSentCounts,
  loadAbandonedRecoveredMetrics,
} from '@/lib/dashboard/queries';
import type { ActivityItem } from '@/lib/dashboard/types';
import {
  browserTimeZone,
  loadOverview,
  needsSetup,
  parseOverviewRange,
  type DashboardOverview,
  type OverviewRange,
} from '@/lib/dashboard/overview';
import { derivePresence } from '@/lib/presence';

import { ActivityFeed } from '@/components/dashboard/activity-feed';
import {
  AttentionRow,
  SummaryTile,
} from '@/components/dashboard/attention-row';
import { CampaignsCard } from '@/components/dashboard/campaigns-card';
import { KpiRow } from '@/components/dashboard/kpi-row';
import { MessageVolumeCard } from '@/components/dashboard/message-volume-card';
import { OverviewHeader } from '@/components/dashboard/overview-header';
import { PipelineCard } from '@/components/dashboard/pipeline-card';
import { ReplyQueueCard } from '@/components/dashboard/reply-queue-card';
import { SetupChecklist } from '@/components/dashboard/setup-checklist';
import { TeamCard } from '@/components/dashboard/team-card';

const ClassicDashboard = dynamic(
  () => import('@/components/dashboard/classic-dashboard')
);

const POLL_MS = 60_000;
const MIN_REFRESH_MS = 15_000;

export default function DashboardPage() {
  const { accountId } = useAuth();
  if (!accountId) return null;
  return (
    <Suspense fallback={null}>
      <DashboardPageInner key={accountId} />
    </Suspense>
  );
}

function DashboardPageInner() {
  const t = useTranslations('Dashboard.overview');
  const router = useRouter();
  const searchParams = useSearchParams();
  const range = parseOverviewRange(searchParams.get('range'));
  const { defaultCurrency, profile, account, accountId } = useAuth();
  const modules = account?.enabled_modules;
  const pipelines = hasModule(modules, 'pipelines');
  const broadcasts = hasModule(modules, 'broadcasts');
  const commerce = hasModule(modules, 'commerce');
  const [legacy, setLegacy] = useState(false);

  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [failed, setFailed] = useState(false);
  const [activity, setActivity] = useState<ActivityItem[] | null>(null);
  const [activityLoading, setActivityLoading] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const requestRefresh = useRef<() => void>(() => {});
  const hasOverview = overview !== null;
  const automations = hasModule(modules, 'automations');

  useEffect(() => {
    if (legacy) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number | undefined;
    let busy = false;
    let pending = false;
    let scheduled = false;
    let lastStart = 0;

    // Keep one request in flight. A burst of events schedules one trailing
    // update, even when new messages arrive continuously.
    function schedule() {
      if (signal.aborted || document.hidden) return;
      if (busy) {
        pending = true;
        return;
      }
      if (scheduled) return;
      scheduled = true;
      const delay = Math.max(2_000, lastStart + MIN_REFRESH_MS - Date.now());
      window.clearTimeout(timer);
      timer = window.setTimeout(run, delay);
    }

    async function run() {
      scheduled = false;
      if (signal.aborted || document.hidden || busy) return;
      window.clearTimeout(timer);
      busy = true;
      lastStart = Date.now();
      try {
        const data = await loadOverview(
          createClient(),
          range,
          browserTimeZone(),
          signal
        );
        if (signal.aborted) return;
        setOverview(data);
        setFailed(false);
        setNow(Date.now());
      } catch (err) {
        if (signal.aborted) return;
        if (
          err &&
          typeof err === 'object' &&
          'code' in err &&
          err.code === 'PGRST202'
        ) {
          setLegacy(true);
          return;
        }
        console.error('[dashboard] overview failed:', err);
        setFailed(true);
      } finally {
        busy = false;
        if (!signal.aborted && !document.hidden) {
          if (pending) schedule();
          else timer = window.setTimeout(run, POLL_MS);
        }
        pending = false;
      }
    }

    function onVisibility() {
      if (document.hidden) {
        scheduled = false;
        window.clearTimeout(timer);
      } else void run();
    }
    requestRefresh.current = schedule;
    document.addEventListener('visibilitychange', onVisibility);
    void run();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [range, legacy]);

  const showActivity = hasOverview && !needsSetup(overview.setup);
  useEffect(() => {
    if (!showActivity || legacy) return;
    let cancelled = false;
    loadActivity(createClient(), 50, { pipelines, broadcasts, automations })
      .then((items) => {
        if (!cancelled) setActivity(items);
      })
      .catch((err) => console.error('[dashboard] activity failed:', err))
      .finally(() => {
        if (!cancelled) setActivityLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [showActivity, legacy, pipelines, broadcasts, automations]);

  const scheduleRefresh = useCallback(() => requestRefresh.current(), []);
  useRealtime({
    channelName: 'dashboard-overview',
    accountId,
    enabled: !legacy,
    onMessageEvent: scheduleRefresh,
    onConversationEvent: scheduleRefresh,
  });

  const handleRangeChange = useCallback(
    (next: OverviewRange) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set('range', String(next));
      setFailed(false);
      router.replace(`/dashboard?${params.toString()}`, { scroll: false });
    },
    [router, searchParams]
  );

  const data = overview?.days === range ? overview : null;

  const onlineCount = useMemo(
    () =>
      (overview?.replies.team ?? []).filter(
        (m) =>
          derivePresence(m.presence ?? undefined, m.lastSeenAt, now) ===
          'online'
      ).length,
    [overview, now]
  );

  if (legacy) return <ClassicDashboard />;

  if (failed && !data) {
    return (
      <div className="border-border flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed py-16 text-center">
        <p className="text-muted-foreground text-sm">{t('loadFailed')}</p>
        <Button variant="outline" size="sm" onClick={scheduleRefresh}>
          {t('retry')}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <OverviewHeader
        data={data}
        now={now}
        name={profile?.full_name ?? null}
        range={range}
        onRangeChange={handleRangeChange}
      />

      <div className="@container">
        <div className="grid grid-cols-1 gap-3 @min-[27rem]:grid-cols-2 @min-[43rem]:grid-cols-3 @min-[60rem]:not-has-[>:nth-child(6)]:grid-cols-5 @min-[74rem]:has-[>:nth-child(6)]:grid-cols-6">
          {hasOverview && accountId ? (
            <DailySummary
              key={accountId}
              accountId={accountId}
              commerce={commerce}
              defaultCurrency={defaultCurrency}
            />
          ) : (
            <div className="bg-muted h-[106px] animate-pulse rounded-xl" />
          )}
          <AttentionRow data={data} now={now} onlineCount={onlineCount} />
        </div>
      </div>
      {data && needsSetup(data.setup) ? (
        <SetupChecklist setup={data.setup} />
      ) : (
        <>
          <KpiRow data={data} currency={defaultCurrency} />

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
            <MessageVolumeCard data={data} />
            <ReplyQueueCard data={data} now={now} />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-[repeat(auto-fit,minmax(320px,1fr))]">
            {pipelines && (
              <PipelineCard data={data} currency={defaultCurrency} />
            )}
            <TeamCard data={data} now={now} />
            {broadcasts && (
              <div className="lg:col-span-2 2xl:col-span-1">
                <CampaignsCard data={data} />
              </div>
            )}
          </div>

          <ActivityFeed items={activity} loading={activityLoading} />
        </>
      )}
    </div>
  );
}

function DailySummary({
  accountId,
  commerce,
  defaultCurrency,
}: {
  accountId: string;
  commerce: boolean;
  defaultCurrency: string;
}) {
  const t = useTranslations('Dashboard.page');
  const [sent, setSent] = useState<{
    current: number;
    previous: number;
  } | null>(null);
  const [shopify, setShopify] = useState<{
    account: string;
    count: number;
    revenue: string;
  } | null>(null);

  useEffect(() => {
    if (!commerce) return;
    const controller = new AbortController();
    const db = createClient();
    async function refreshShopify() {
      if (document.hidden) return;
      const { data, error } = await db.rpc('shopify_recovery_summary', {
        p_account: accountId,
        p_since: daysAgoStart(30).toISOString(),
      }).abortSignal(controller.signal);
      if (controller.signal.aborted || error || !data) return;
      const amounts: Record<string, number> = data.revenue_by_currency ?? {};
      setShopify(data.reminders_sent || data.recovered_count || data.pending ? {
        account: accountId,
        count: data.recovered_count,
        revenue: Object.entries(amounts)
          .map(([currency, amount]) => formatCurrency(amount, currency))
          .join(' / ') || (data.recovered_count ? '\u2014' : formatCurrency(0, defaultCurrency)),
      } : null);
    }
    void refreshShopify();
    const timer = setInterval(refreshShopify, 300000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [accountId, commerce, defaultCurrency]);

  const [recovered, setRecovered] = useState<{
    count: number;
    revenue: number;
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const db = createClient();
    let retrySummaryAt = 0;
    let busy = false;

    async function loadSeparateCards() {
      const [counts, recovery] = await Promise.allSettled([
        loadSentCounts(db),
        commerce ? loadAbandonedRecoveredMetrics(db, accountId, 30) : null,
      ]);
      if (controller.signal.aborted) return;
      if (counts.status === 'fulfilled') setSent(counts.value);
      if (recovery.status === 'fulfilled') setRecovered(recovery.value);
      if (counts.status === 'rejected') throw counts.reason;
      if (recovery.status === 'rejected') throw recovery.reason;
    }

    async function refresh() {
      if (document.hidden || busy) return;
      busy = true;
      try {
        if (Date.now() < retrySummaryAt) {
          await loadSeparateCards();
          return;
        }
        const { data, error } = await db
          .rpc('dashboard_daily_summary', {
            p_account_id: accountId,
            p_yesterday: daysAgoStart(1).toISOString(),
            p_today: daysAgoStart(0).toISOString(),
            p_tomorrow: daysAgoStart(-1).toISOString(),
            p_recovery_start: daysAgoStart(30).toISOString(),
            p_commerce: commerce,
          })
          .abortSignal(controller.signal)
          .single<{
            today_count: number;
            yesterday_count: number;
            recovered_count: number | null;
            revenue: number | null;
          }>();
        if (controller.signal.aborted) return;
        if (error?.code === 'PGRST202') {
          // Older deployments have the individual queries but not migration 091.
          retrySummaryAt = Date.now() + 10 * POLL_MS;
          await loadSeparateCards();
          return;
        }
        if (error) throw error;
        setSent({
          current: Number(data.today_count),
          previous: Number(data.yesterday_count),
        });
        setRecovered(
          data.recovered_count == null
            ? null
            : {
                count: Number(data.recovered_count),
                revenue: Number(data.revenue),
              }
        );
      } catch (error) {
        if (!controller.signal.aborted)
          console.error(
            '[dashboard] daily summary failed',
            error && typeof error === 'object' && 'message' in error
              ? ['code' in error ? error.code : '', error.message]
                  .join(' ')
                  .trim()
              : String(error)
          );
      } finally {
        busy = false;
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, POLL_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [accountId, commerce]);

  const delta = sent ? sent.current - sent.previous : 0;
  return (
    <>
      <SummaryTile
        tone="calm"
        label={t('messagesSentToday')}
        icon={Send}
        value={sent?.current ?? null}
        meta={
          sent && (
            <span
              className={
                delta < 0
                  ? 'text-status-critical'
                  : delta > 0
                    ? 'text-status-good'
                    : undefined
              }
            >
              {deltaLabel(
                delta,
                t('vsYesterday'),
                t('noChange', { suffix: t('vsYesterday') })
              )}
            </span>
          )
        }
      />
      {commerce && shopify?.account === accountId && (
        <SummaryTile
          tone="calm"
          label={t('shopifyRecovered')}
          icon={ShoppingBag}
          value={shopify.count}
          meta={t('abandonedRecoveredSubtitle', {
            revenue: shopify.revenue,
            days: 30,
          })}
        />
      )}
      {commerce && recovered && (
        <SummaryTile
          tone="calm"
          label={t('abandonedRecovered')}
          icon={ShoppingBag}
          value={recovered.count}
          meta={t('abandonedRecoveredSubtitle', {
            revenue: formatCurrency(recovered.revenue, defaultCurrency),
            days: 30,
          })}
        />
      )}
    </>
  );
}

function deltaLabel(
  delta: number,
  suffix: string,
  noChangeLabel: string
): string {
  if (delta === 0) return noChangeLabel;
  const sign = delta > 0 ? '+' : '';
  return `${sign}${delta.toLocaleString()} ${suffix}`;
}
