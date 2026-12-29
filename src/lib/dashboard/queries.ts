import type { SupabaseClient } from '@supabase/supabase-js';
import {
  daysAgoStart,
  DOW_SHORT_MON_FIRST,
  lastNDayKeysIST,
  mondayIndex,
  startOfLocalDay,
} from './date-utils';
import type {
  ActivityItem,
  ConversationsSeriesPoint,
  MetricsBundle,
  PipelineDonutData,
  PipelineStageSlice,
  ResponseTimeBucket,
  ResponseTimeSummary,
} from './types';

// ------------------------------------------------------------
// Dashboard loaders. Lightweight counts stay on PostgREST; heavy
// series / template rollups use SQL RPCs (migration 078).
// ------------------------------------------------------------

type DB = SupabaseClient;

const DEAL_VALUE_PAGE = 1000;

async function loadOpenDealsTotals(
  db: DB
): Promise<{ openDealsValue: number; openDealsCount: number }> {
  let offset = 0;
  let openDealsValue = 0;
  let openDealsCount = 0;

  while (true) {
    const { data, error } = await db
      .from('deals')
      .select('value')
      .eq('status', 'open')
      .range(offset, offset + DEAL_VALUE_PAGE - 1);
    if (error) throw error;

    const rows = (data ?? []) as { value: number | null }[];
    if (rows.length === 0) break;
    openDealsCount += rows.length;
    for (const d of rows) openDealsValue += d.value ?? 0;
    if (rows.length < DEAL_VALUE_PAGE) break;
    offset += DEAL_VALUE_PAGE;
  }

  return { openDealsValue, openDealsCount };
}

// --- 1. Metric cards ---------------------------------------------------

export async function loadSentCounts(db: DB) {
  const { data, error } = await db.rpc('dashboard_sent_counts', {
    p_yesterday: daysAgoStart(1).toISOString(),
    p_today: startOfLocalDay().toISOString(),
    p_tomorrow: daysAgoStart(-1).toISOString(),
  });
  if (error) console.error('[dashboard] sent counts unavailable', error);
  return data?.[0]
    ? {
        current: Number(data[0].today_count),
        previous: Number(data[0].yesterday_count),
      }
    : null;
}

export async function loadMetrics(db: DB): Promise<MetricsBundle> {
  const todayStart = startOfLocalDay().toISOString();
  const yesterdayStart = daysAgoStart(1).toISOString();

  const [
    openConvCur,
    newConvToday,
    newConvYesterday,
    newContactsToday,
    newContactsYesterday,
    openDealsTotals,
    sentCounts,
  ] = await Promise.all([
    db
      .from('conversations')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'open'),
    db
      .from('conversations')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'open')
      .gte('created_at', todayStart),
    db
      .from('conversations')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'open')
      .gte('created_at', yesterdayStart)
      .lt('created_at', todayStart),
    db
      .from('contacts')
      .select('id', { count: 'exact', head: true })
      .gte('created_at', todayStart),
    db
      .from('contacts')
      .select('id', { count: 'exact', head: true })
      .gte('created_at', yesterdayStart)
      .lt('created_at', todayStart),
    loadOpenDealsTotals(db),
    loadSentCounts(db),
  ]);

  const { openDealsValue, openDealsCount } = openDealsTotals;

  return {
    activeConversations: {
      current: openConvCur.count ?? 0,
      // "vs yesterday" on a current-state count has no clean answer
      // without snapshots — we show the delta in NEW open conversations
      // today vs yesterday. That's the business-meaningful daily signal.
      previous: (newConvToday.count ?? 0) - (newConvYesterday.count ?? 0),
    },
    newContactsToday: {
      current: newContactsToday.count ?? 0,
      previous: newContactsYesterday.count ?? 0,
    },
    openDealsValue,
    openDealsCount,
    messagesSentToday: sentCounts,
    abandonedRecovered: null,
  };
}

/** Last-N-days Woo abandoned → completed recoveries for the metric card. */
export async function loadAbandonedRecoveredMetrics(
  db: DB,
  accountId: string,
  days = 30
): Promise<{ count: number; revenue: number; days: number } | null> {
  const since = daysAgoStart(days).toISOString();
  // Older deployments return individual carts. Page beyond the REST row cap.
  let count = 0;
  let revenue = 0;
  const pageSize = 500;
  for (;;) {
    const { data, error } = await db
      .from('woocommerce_abandoned_carts')
      .select('id, recovered_total')
      .eq('account_id', accountId)
      .eq('status', 'recovered')
      .gte('recovered_at', since)
      .order('recovered_at', { ascending: false })
      .order('id')
      .range(count, count + pageSize - 1);
    if (error) {
      if (['42P01', '42703', 'PGRST205', 'PGRST204'].includes(error.code))
        return null;
      throw error;
    }
    for (const row of data) {
      const value = Number(row.recovered_total);
      if (Number.isFinite(value)) revenue += value;
    }
    count += data.length;
    if (data.length < pageSize) break;
  }
  if (!count) {
    const { data, error } = await db
      .from('woocommerce_abandoned_carts')
      .select('id')
      .eq('account_id', accountId)
      .limit(1);
    if (error) throw error;
    if (!data.length) return null;
  }
  return { count, revenue, days };
}

// --- 2. Conversations over time ---------------------------------------

export async function loadConversationsSeries(
  db: DB,
  accountId: string,
  rangeDays: number
): Promise<ConversationsSeriesPoint[]> {
  const { data, error } = await db.rpc('dashboard_message_series', {
    p_account_id: accountId,
    p_days: rangeDays,
  });
  if (error) throw error;

  const keys = lastNDayKeysIST(rangeDays);
  const buckets = new Map<string, { incoming: number; outgoing: number }>();
  for (const k of keys) buckets.set(k, { incoming: 0, outgoing: 0 });

  for (const row of (data ?? []) as {
    day: string;
    incoming: number;
    outgoing: number;
  }[]) {
    const key =
      typeof row.day === 'string' ? row.day.slice(0, 10) : String(row.day);
    const bucket = buckets.get(key);
    if (!bucket) continue;
    bucket.incoming += Number(row.incoming ?? 0);
    bucket.outgoing += Number(row.outgoing ?? 0);
  }

  return keys.map((day) => ({
    day,
    ...(buckets.get(day) ?? { incoming: 0, outgoing: 0 }),
  }));
}

// --- 3. Pipeline donut -------------------------------------------------

export async function loadPipelineDonut(db: DB): Promise<PipelineDonutData> {
  const [stagesRes, dealsRes] = await Promise.all([
    db
      .from('pipeline_stages')
      .select('id, name, color, pipeline_id, position')
      .order('position'),
    db.from('deals').select('stage_id, value, status').eq('status', 'open'),
  ]);

  const stages = (stagesRes.data ?? []) as {
    id: string;
    name: string;
    color: string;
  }[];
  const deals = (dealsRes.data ?? []) as {
    stage_id: string;
    value: number | null;
  }[];

  const byStage = new Map<string, { count: number; total: number }>();
  for (const d of deals) {
    const row = byStage.get(d.stage_id) ?? { count: 0, total: 0 };
    row.count += 1;
    row.total += d.value ?? 0;
    byStage.set(d.stage_id, row);
  }

  const slices: PipelineStageSlice[] = stages
    .map((s) => ({
      id: s.id,
      name: s.name,
      color: s.color || '#64748b',
      dealCount: byStage.get(s.id)?.count ?? 0,
      totalValue: byStage.get(s.id)?.total ?? 0,
    }))
    // Hide empty stages from the ring (but we'd still show them in the
    // legend if the user wanted a full breakdown — trimming keeps the
    // visual clean for the common case).
    .filter((s) => s.totalValue > 0 || s.dealCount > 0);

  return {
    stages: slices,
    totalValue: slices.reduce((sum, s) => sum + s.totalValue, 0),
  };
}

// --- 4. Response time by day of week ----------------------------------

export async function loadResponseTime(
  db: DB,
  accountId?: string | null
): Promise<ResponseTimeSummary> {
  // Pairing + DOW / week rollups run in SQL (migration 081) so we do not
  // page ~10k message rows into the browser.
  const now = new Date();
  const fourteenDaysAgo = daysAgoStart(13).toISOString();
  const thisWeekStart = daysAgoStart(mondayIndex(now)).toISOString();
  const lastWeekStart = daysAgoStart(mondayIndex(now) + 7).toISOString();

  let resolvedAccountId = accountId ?? null;
  if (!resolvedAccountId) {
    const { data: profile, error: profileError } = await db
      .from('profiles')
      .select('account_id')
      .limit(1)
      .maybeSingle();
    if (profileError) throw profileError;
    resolvedAccountId =
      (profile as { account_id?: string } | null)?.account_id ?? null;
  }

  if (!resolvedAccountId) {
    return {
      buckets: Array.from({ length: 7 }, (_, dow) => ({
        dow,
        avgMinutes: null,
        samples: 0,
      })),
      thisWeekAvg: null,
      lastWeekAvg: null,
    };
  }

  const { data, error } = await db.rpc('dashboard_response_time', {
    p_account_id: resolvedAccountId,
    p_since: fourteenDaysAgo,
    p_this_week_start: thisWeekStart,
    p_last_week_start: lastWeekStart,
  });
  if (error) throw error;

  const payload = (data ?? {}) as {
    buckets?: { dow: number; avg_minutes: number | null; samples: number }[];
    this_week_avg?: number | null;
    last_week_avg?: number | null;
  };

  const byDow = new Map<number, ResponseTimeBucket>();
  for (const b of payload.buckets ?? []) {
    byDow.set(b.dow, {
      dow: b.dow,
      avgMinutes: b.avg_minutes,
      samples: Number(b.samples ?? 0),
    });
  }

  void DOW_SHORT_MON_FIRST;

  return {
    buckets: Array.from(
      { length: 7 },
      (_, dow) => byDow.get(dow) ?? { dow, avgMinutes: null, samples: 0 }
    ),
    thisWeekAvg: payload.this_week_avg ?? null,
    lastWeekAvg: payload.last_week_avg ?? null,
  };
}

// --- 5. Activity feed --------------------------------------------------

export async function loadActivity(
  db: DB,
  limit = 20,
  modules = { pipelines: true, broadcasts: true, automations: true }
): Promise<ActivityItem[]> {
  // Pull ~10 from each source (plenty of headroom after merge-sort),
  // then interleave by timestamp. The individual per-table limits
  // keep the payload small; the final limit is enforced after sort.
  const [msgs, contacts, deals, broadcasts, autoLogs] = await Promise.all([
    db
      .from('messages')
      .select(
        'id, content_text, sender_type, created_at, conversation_id, conversations(contact_id, contacts(name, phone))'
      )
      .eq('sender_type', 'customer')
      .order('created_at', { ascending: false })
      .limit(10),
    db
      .from('contacts')
      .select('id, name, phone, created_at')
      .order('created_at', { ascending: false })
      .limit(10),
    modules.pipelines
      ? db
          .from('deals')
          .select('id, title, updated_at, stage:pipeline_stages(name)')
          .order('updated_at', { ascending: false })
          .limit(10)
      : { data: [] },
    modules.broadcasts
      ? db
          .from('broadcasts')
          .select('id, name, status, total_recipients, created_at')
          .order('created_at', { ascending: false })
          .limit(5)
      : { data: [] },
    modules.automations
      ? db
          .from('automation_logs')
          .select(
            'id, trigger_event, status, created_at, automation:automations(name), contact:contacts(name, phone)'
          )
          .order('created_at', { ascending: false })
          .limit(10)
      : { data: [] },
  ]);

  const items: ActivityItem[] = [];

  // PostgREST returns nested selections as arrays by default, even when
  // the foreign key is 1:1. We normalise by taking [0] on each level.
  for (const m of (msgs.data ?? []) as unknown as Array<{
    id: string;
    content_text: string | null;
    created_at: string;
    conversation_id: string;
    conversations:
      | {
          contact_id: string | null;
          contacts:
            | { name: string | null; phone: string }[]
            | { name: string | null; phone: string }
            | null;
        }[]
      | {
          contact_id: string | null;
          contacts:
            | { name: string | null; phone: string }[]
            | { name: string | null; phone: string }
            | null;
        }
      | null;
  }>) {
    const conv = Array.isArray(m.conversations)
      ? m.conversations[0]
      : m.conversations;
    const contact = Array.isArray(conv?.contacts)
      ? conv?.contacts[0]
      : conv?.contacts;
    const who = contact?.name || contact?.phone || 'Unknown';
    items.push({
      id: `msg-${m.id}`,
      kind: 'message',
      text: `New message from ${who}`,
      at: m.created_at,
      href: `/inbox?c=${m.conversation_id}`,
    });
  }

  for (const c of (contacts.data ?? []) as Array<{
    id: string;
    name: string | null;
    phone: string;
    created_at: string;
  }>) {
    items.push({
      id: `contact-${c.id}`,
      kind: 'contact',
      text: `New contact: ${c.name || c.phone}`,
      at: c.created_at,
      href: '/contacts',
    });
  }

  for (const d of (deals.data ?? []) as unknown as Array<{
    id: string;
    title: string;
    updated_at: string;
    stage: { name: string }[] | { name: string } | null;
  }>) {
    const stage = Array.isArray(d.stage) ? d.stage[0] : d.stage;
    items.push({
      id: `deal-${d.id}`,
      kind: 'deal',
      text: stage?.name
        ? `Deal "${d.title}" in ${stage.name}`
        : `Deal "${d.title}" updated`,
      at: d.updated_at,
      href: '/pipelines',
    });
  }

  for (const b of (broadcasts.data ?? []) as Array<{
    id: string;
    name: string;
    status: string;
    total_recipients: number;
    created_at: string;
  }>) {
    const label =
      b.status === 'sent'
        ? `sent to ${b.total_recipients} contacts`
        : `${b.status} (${b.total_recipients} recipients)`;
    items.push({
      id: `broadcast-${b.id}`,
      kind: 'broadcast',
      text: `Broadcast "${b.name}" ${label}`,
      at: b.created_at,
      href: '/broadcasts',
    });
  }

  for (const l of (autoLogs.data ?? []) as unknown as Array<{
    id: string;
    trigger_event: string;
    status: string;
    created_at: string;
    automation: { name: string }[] | { name: string } | null;
    contact:
      | { name: string | null; phone: string }[]
      | { name: string | null; phone: string }
      | null;
  }>) {
    const automation = Array.isArray(l.automation)
      ? l.automation[0]
      : l.automation;
    const contact = Array.isArray(l.contact) ? l.contact[0] : l.contact;
    const who = contact?.name || contact?.phone || 'a contact';
    const autoName = automation?.name || 'Automation';
    items.push({
      id: `auto-${l.id}`,
      kind: 'automation',
      text: `Automation "${autoName}" ${l.status === 'failed' ? 'failed for' : 'triggered for'} ${who}`,
      at: l.created_at,
    });
  }

  return items
    .sort((a, b) => (a.at > b.at ? -1 : a.at < b.at ? 1 : 0))
    .slice(0, limit);
}
