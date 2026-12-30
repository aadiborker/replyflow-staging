'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import {
  CONVERSATION_LIST_SELECT,
  INBOX_PAGE_SIZE,
  attachContactTagsToConversations,
  normalizeConversations,
  sortConversationsByRecent,
} from '@/lib/inbox/conversations';
import {
  getCachedFilterMeta,
  setCachedFilterMeta,
} from '@/lib/inbox/filter-meta-cache';
import {
  InboxFiltersPanel,
  dateRangeToSince,
  type BroadcastOption,
  type InboxAdvancedFilters,
} from '@/components/inbox/inbox-filters-panel';
import { cn } from '@/lib/utils';
import type { Conversation, ConversationStatus, Tag } from '@/types';
import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';

interface ConversationListProps {
  initialFilter?: string | null;
  activeConversationId: string | null;
  onSelect: (conversation: Conversation) => void;
  conversations: Conversation[];
  onConversationsLoaded: (conversations: Conversation[]) => void;
  /**
   * Increment to force the fetch effect below to refire. The parent
   * bumps this on realtime reconnect / tab visibility → visible so the
   * list catches up on any events sent while the WS was disconnected
   * or the tab was throttled. Optional so existing callers keep working.
   */
  resyncToken?: number;
}

const STATUS_COLORS: Record<ConversationStatus, string> = {
  open: 'bg-primary',
  pending: 'bg-amber-500',
  closed: 'bg-muted-foreground',
};

type InboxFilter =
  ConversationStatus | 'all' | 'unread' | 'waiting' | 'unassigned' | 'expiring';

const DEFAULT_ADVANCED: InboxAdvancedFilters = {
  hasReply: false,
  dateRange: '7d',
  broadcastId: null,
  templateName: null,
  tagIds: [],
  company: null,
};

export function ConversationList({
  initialFilter,
  activeConversationId,
  onSelect,
  conversations,
  onConversationsLoaded,
  resyncToken = 0,
}: ConversationListProps) {
  const t = useTranslations('Inbox.conversationList');
  const { accountId } = useAuth();

  const FILTER_OPTIONS: { label: string; value: InboxFilter }[] = useMemo(
    () => [
      { label: t('filterAll'), value: 'all' },
      { label: t('filterUnread'), value: 'unread' },
      { label: t('filterWaiting'), value: 'waiting' },
      { label: t('filterUnassigned'), value: 'unassigned' },
      { label: t('filterExpiring'), value: 'expiring' },
      { label: t('filterOpen'), value: 'open' },
      { label: t('filterPending'), value: 'pending' },
      { label: t('filterClosed'), value: 'closed' },
    ],
    [t]
  );

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<InboxFilter>(
    () =>
      FILTER_OPTIONS.find((opt) => opt.value === initialFilter)?.value ?? 'all'
  );
  const [advanced, setAdvanced] =
    useState<InboxAdvancedFilters>(DEFAULT_ADVANCED);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [nextOffset, setNextOffset] = useState(0);
  const [tags, setTags] = useState<Tag[]>([]);
  const [broadcasts, setBroadcasts] = useState<BroadcastOption[]>([]);
  const [templates, setTemplates] = useState<string[]>([]);
  const [companies, setCompanies] = useState<string[]>([]);
  const chipsRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateChipArrows = useCallback(() => {
    const el = chipsRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 1);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  }, []);

  useEffect(() => {
    const el = chipsRef.current;
    if (!el) return;
    const observer = new ResizeObserver(updateChipArrows);
    observer.observe(el);
    for (const child of el.children) observer.observe(child);
    updateChipArrows();
    return () => observer.disconnect();
  }, [updateChipArrows]);

  const onConversationsLoadedRef = useRef(onConversationsLoaded);
  useEffect(() => {
    onConversationsLoadedRef.current = onConversationsLoaded;
  });

  const loadedRef = useRef<Conversation[]>([]);

  // Debounce search → server-side RPC.
  useEffect(() => {
    const handle = window.setTimeout(() => {
      setSearch(searchInput.trim());
    }, 300);
    return () => window.clearTimeout(handle);
  }, [searchInput]);

  useEffect(() => {
    if (!accountId) return;
    const supabase = createClient();
    let cancelled = false;
    (async () => {
      const cacheKey = `inbox-filter-meta:${accountId}`;
      type Meta = {
        tags: Tag[];
        broadcasts: BroadcastOption[];
        templates: string[];
        companies: string[];
      };
      const cached = getCachedFilterMeta<Meta>(cacheKey);
      if (cached) {
        setTags(cached.tags);
        setBroadcasts(cached.broadcasts);
        setTemplates(cached.templates);
        setCompanies(cached.companies);
        return;
      }

      const [tagsRes, broadcastsRes, templatesRes, companiesRes] =
        await Promise.all([
          supabase
            .from('tags')
            .select('id, user_id, name, color, created_at')
            .order('name'),
          supabase
            .from('broadcasts')
            .select('id, name')
            .eq('account_id', accountId)
            .order('created_at', { ascending: false })
            .limit(40),
          supabase
            .from('message_templates')
            .select('name')
            .eq('account_id', accountId)
            .order('name')
            .limit(500),
          supabase.rpc('list_contact_companies', {
            p_account_id: accountId,
            p_search: null,
            p_limit: 200,
          }),
        ]);
      if (cancelled) return;
      const nextTags = (tagsRes.data as Tag[] | null) ?? [];
      const nextBroadcasts = (
        (broadcastsRes.data as BroadcastOption[] | null) ?? []
      ).filter((b) => b.name);
      const nextTemplates = [
        ...new Set(
          ((templatesRes.data as { name: string }[] | null) ?? [])
            .map((r) => r.name)
            .filter(Boolean)
        ),
      ];
      const nextCompanies = (
        (companiesRes.data as { company: string }[] | null) ?? []
      )
        .map((r) => r.company)
        .filter(Boolean);

      setTags(nextTags);
      setBroadcasts(nextBroadcasts);
      setTemplates(nextTemplates);
      setCompanies(nextCompanies);
      setCachedFilterMeta<Meta>(cacheKey, {
        tags: nextTags,
        broadcasts: nextBroadcasts,
        templates: nextTemplates,
        companies: nextCompanies,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  const fetchPage = useCallback(
    async (offset: number, replace: boolean) => {
      if (!accountId) return null;
      const supabase = createClient();

      const status = filter === 'all' || filter === 'unread' ? null : filter;
      const unreadOnly = filter === 'unread';

      const { data: idRows, error: rpcError } = await supabase.rpc(
        'list_inbox_conversation_ids',
        {
          p_account_id: accountId,
          p_limit: INBOX_PAGE_SIZE,
          p_offset: offset,
          p_search: search || null,
          p_has_reply: advanced.hasReply ? true : null,
          p_since: dateRangeToSince(advanced.dateRange),
          p_broadcast_id: advanced.broadcastId,
          p_template_name: advanced.templateName,
          p_tag_ids: advanced.tagIds.length > 0 ? advanced.tagIds : null,
          p_company: advanced.company,
          p_status: status,
          p_unread_only: unreadOnly ? true : null,
        }
      );

      if (rpcError) {
        console.error('Failed to list inbox conversation ids:', {
          message: rpcError.message,
          details: rpcError.details,
          hint: rpcError.hint,
          code: rpcError.code,
        });
        toast.error(rpcError.message || t('toastFailedLoad'));
        setHasMore(false);
        return null;
      }

      const ids = ((idRows ?? []) as { conversation_id: string }[]).map(
        (r) => r.conversation_id
      );
      if (ids.length === 0) {
        if (replace) {
          loadedRef.current = [];
          onConversationsLoadedRef.current([]);
        }
        setHasMore(false);
        setNextOffset(offset);
        return [];
      }

      const { data, error } = await supabase
        .from('conversations')
        .select(CONVERSATION_LIST_SELECT)
        .in('id', ids);

      if (error) {
        console.error('Failed to fetch conversations:', {
          message: error.message,
          details: error.details,
          hint: error.hint,
          code: error.code,
        });
        toast.error(error.message || t('toastFailedLoad'));
        setHasMore(false);
        return null;
      }

      const byId = new Map(
        normalizeConversations(
          (data ?? []) as unknown as Parameters<
            typeof normalizeConversations
          >[0]
        ).map((c) => [c.id, c])
      );
      let page = ids
        .map((id) => byId.get(id))
        .filter((c): c is Conversation => Boolean(c));
      page = await attachContactTagsToConversations(supabase, page);

      if (replace) {
        loadedRef.current = page;
      } else {
        const seen = new Set(loadedRef.current.map((c) => c.id));
        loadedRef.current = sortConversationsByRecent([
          ...loadedRef.current,
          ...page.filter((c) => !seen.has(c.id)),
        ]);
      }
      onConversationsLoadedRef.current(loadedRef.current);
      setHasMore(ids.length === INBOX_PAGE_SIZE);
      setNextOffset(offset + ids.length);
      return page;
    },
    [accountId, advanced, filter, search, t]
  );

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset paging when the conversation query changes.
    setLoading(true);
    setHasMore(true);
    setNextOffset(0);
    loadedRef.current = [];

    (async () => {
      const page = await fetchPage(0, true);
      if (cancelled) return;
      setLoading(false);
      if (!page) onConversationsLoadedRef.current([]);
    })();

    return () => {
      cancelled = true;
    };
  }, [resyncToken, fetchPage, accountId]);

  const handleLoadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    await fetchPage(nextOffset, false);
    setLoadingMore(false);
  }, [fetchPage, hasMore, loadingMore, nextOffset]);

  const tagsById = useMemo(() => {
    const m = new Map<string, Tag>();
    for (const tag of tags) m.set(tag.id, tag);
    return m;
  }, [tags]);

  const advancedActiveCount = useMemo(() => {
    let n = 0;
    if (advanced.hasReply) n += 1;
    if (advanced.dateRange !== '7d') n += 1;
    if (advanced.broadcastId) n += 1;
    if (advanced.templateName) n += 1;
    if (advanced.tagIds.length) n += 1;
    if (advanced.company) n += 1;
    return n;
  }, [advanced]);

  const hasActiveChips =
    advanced.hasReply ||
    advanced.dateRange !== '7d' ||
    Boolean(advanced.broadcastId) ||
    Boolean(advanced.templateName) ||
    advanced.tagIds.length > 0 ||
    Boolean(advanced.company);

  const unreadCount = useMemo(
    () => conversations.filter((c) => c.unread_count > 0).length,
    [conversations]
  );

  const statusCounts = useMemo(() => {
    let open = 0;
    let pending = 0;
    let closed = 0;
    for (const c of conversations) {
      if (c.status === 'open') open += 1;
      else if (c.status === 'pending') pending += 1;
      else if (c.status === 'closed') closed += 1;
    }
    return { open, pending, closed };
  }, [conversations]);

  const pillClass = (active: boolean) =>
    cn(
      'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium whitespace-nowrap transition-colors',
      active
        ? 'border-transparent bg-primary text-primary-foreground'
        : 'border-border bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground'
    );

  const broadcastName = advanced.broadcastId
    ? broadcasts.find((b) => b.id === advanced.broadcastId)?.name
    : null;

  return (
    <div className="border-border bg-card flex h-full w-full min-w-0 flex-col border-r">
      <div className="border-border space-y-2 border-b p-3">
        <div className="flex min-w-0 items-center gap-2">
          <div className="shrink-0">
            <InboxFiltersPanel
              filters={advanced}
              onChange={setAdvanced}
              tags={tags}
              companies={companies}
              broadcasts={broadcasts}
              templates={templates}
              activeCount={advancedActiveCount}
            />
          </div>
          <div className="relative min-w-0 flex-1">
            <Search className="text-muted-foreground absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2" />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t('searchPlaceholderServer')}
              className="border-border bg-muted text-foreground placeholder-muted-foreground focus:border-primary/50 pl-9 text-sm"
            />
          </div>
        </div>

        {/* Status chips stay short; advanced filters live in the panel */}
        <div className="flex min-w-0 items-center gap-1">
          <button
            type="button"
            aria-label="Scroll filters left"
            disabled={!canScrollLeft}
            onClick={() =>
              chipsRef.current?.scrollBy({ left: -180, behavior: 'smooth' })
            }
            className="border-border text-muted-foreground hover:bg-muted flex size-8 shrink-0 items-center justify-center rounded-full border disabled:opacity-30"
          >
            <ChevronLeft className="size-4" />
          </button>
          <div
            ref={chipsRef}
            onScroll={updateChipArrows}
            className="flex min-w-0 flex-1 [scrollbar-width:none] items-center gap-2 overflow-x-auto pb-0.5 [&::-webkit-scrollbar]:hidden"
          >
            {FILTER_OPTIONS.map((opt) => {
              const count =
                opt.value === 'unread'
                  ? unreadCount
                  : opt.value === 'open'
                    ? statusCounts.open
                    : opt.value === 'pending'
                      ? statusCounts.pending
                      : opt.value === 'closed'
                        ? statusCounts.closed
                        : null;
              const showCount =
                count != null && opt.value !== 'all' && count > 0;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setFilter(opt.value)}
                  className={pillClass(filter === opt.value)}
                >
                  {opt.label}
                  {showCount ? (
                    <span
                      className={cn(
                        'tabular-nums',
                        filter === opt.value
                          ? 'text-primary-foreground/90'
                          : 'text-muted-foreground'
                      )}
                    >
                      {count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            aria-label="Scroll filters right"
            disabled={!canScrollRight}
            onClick={() =>
              chipsRef.current?.scrollBy({ left: 180, behavior: 'smooth' })
            }
            className="border-border text-muted-foreground hover:bg-muted flex size-8 shrink-0 items-center justify-center rounded-full border disabled:opacity-30"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>

        {hasActiveChips ? (
          <div className="flex flex-wrap items-center gap-1">
            {advanced.hasReply ? (
              <button
                type="button"
                onClick={() =>
                  setAdvanced((prev) => ({ ...prev, hasReply: false }))
                }
                className="bg-muted text-foreground hover:bg-muted/70 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px]"
              >
                {t('hasReply')}
                <X className="h-3 w-3" />
              </button>
            ) : null}
            {advanced.dateRange !== '7d' ? (
              <button
                type="button"
                onClick={() =>
                  setAdvanced((prev) => ({ ...prev, dateRange: '7d' }))
                }
                className="bg-muted text-foreground hover:bg-muted/70 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px]"
              >
                {advanced.dateRange === '1d'
                  ? t('dateRange1d')
                  : advanced.dateRange === '30d'
                    ? t('dateRange30d')
                    : t('dateRangeAll')}
                <X className="h-3 w-3" />
              </button>
            ) : null}
            {broadcastName ? (
              <button
                type="button"
                onClick={() =>
                  setAdvanced((prev) => ({ ...prev, broadcastId: null }))
                }
                className="bg-muted text-foreground hover:bg-muted/70 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px]"
              >
                <span className="max-w-28 truncate">{broadcastName}</span>
                <X className="h-3 w-3" />
              </button>
            ) : null}
            {advanced.templateName ? (
              <button
                type="button"
                onClick={() =>
                  setAdvanced((prev) => ({ ...prev, templateName: null }))
                }
                className="bg-muted text-foreground hover:bg-muted/70 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px]"
              >
                <span className="max-w-28 truncate">
                  {advanced.templateName}
                </span>
                <X className="h-3 w-3" />
              </button>
            ) : null}
            {advanced.tagIds.map((id) => {
              const tag = tagsById.get(id);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() =>
                    setAdvanced((prev) => ({
                      ...prev,
                      tagIds: prev.tagIds.filter((tid) => tid !== id),
                    }))
                  }
                  className="bg-muted text-foreground hover:bg-muted/70 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px]"
                >
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{
                      backgroundColor: tag?.color ?? 'var(--muted-foreground)',
                    }}
                  />
                  <span className="max-w-24 truncate">
                    {tag?.name ?? t('tags')}
                  </span>
                  <X className="h-3 w-3" />
                </button>
              );
            })}
            {advanced.company ? (
              <button
                type="button"
                onClick={() =>
                  setAdvanced((prev) => ({ ...prev, company: null }))
                }
                className="bg-muted text-foreground hover:bg-muted/70 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px]"
              >
                <span className="max-w-24 truncate">{advanced.company}</span>
                <X className="h-3 w-3" />
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setAdvanced(DEFAULT_ADVANCED)}
              className="text-muted-foreground hover:text-foreground px-1 text-[11px]"
            >
              {t('clearAll')}
            </button>
          </div>
        ) : null}

        <p className="text-muted-foreground text-[11px]">
          {t('loadedCount', { count: conversations.length })}
        </p>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <div className="border-primary h-5 w-5 animate-spin rounded-full border-2 border-t-transparent" />
          </div>
        ) : conversations.length === 0 ? (
          <div className="space-y-3 px-4 py-12 text-center">
            <p className="text-muted-foreground text-sm">
              {t('noConversations')}
            </p>
            {hasMore ? (
              <button
                type="button"
                onClick={handleLoadMore}
                disabled={loadingMore}
                className="border-border bg-muted/40 text-foreground hover:bg-muted rounded-md border px-3 py-2 text-sm disabled:opacity-60"
              >
                {loadingMore ? t('loadingMore') : t('loadMore')}
              </button>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col">
            {conversations.map((conv) => (
              <ConversationItem
                key={conv.id}
                conversation={conv}
                isActive={conv.id === activeConversationId}
                onSelect={onSelect}
                t={t}
              />
            ))}
            {hasMore ? (
              <div className="border-border border-t p-3">
                <button
                  type="button"
                  onClick={handleLoadMore}
                  disabled={loadingMore}
                  className="border-border bg-muted/40 text-foreground hover:bg-muted w-full rounded-md border px-3 py-2 text-sm disabled:opacity-60"
                >
                  {loadingMore ? t('loadingMore') : t('loadMore')}
                </button>
              </div>
            ) : null}
          </div>
        )}
      </ScrollArea>
    </div>
  );
}

interface ConversationItemProps {
  conversation: Conversation;
  isActive: boolean;
  onSelect: (conversation: Conversation) => void;
  t: ReturnType<typeof useTranslations>;
}

function ConversationItem({
  conversation,
  isActive,
  onSelect,
  t,
}: ConversationItemProps) {
  const contact = conversation.contact;
  const displayName = contact?.name || contact?.phone || t('unknown');
  const initials = displayName.charAt(0).toUpperCase();

  const handleClick = useCallback(() => {
    onSelect(conversation);
  }, [onSelect, conversation]);

  const timeAgo = conversation.last_message_at
    ? formatDistanceToNow(new Date(conversation.last_message_at), {
        addSuffix: false,
      })
    : '';

  return (
    <button
      onClick={handleClick}
      className={cn(
        'hover:bg-muted/50 flex w-full min-w-0 items-start gap-3 px-3 py-3 text-left transition-colors',
        isActive && 'border-primary bg-muted/70 border-l-2'
      )}
    >
      <div className="bg-muted text-foreground flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-medium">
        {contact?.avatar_url ? (
          <img
            src={contact.avatar_url}
            alt={displayName}
            className="h-10 w-10 rounded-full object-cover"
          />
        ) : (
          initials
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-foreground truncate text-sm font-medium">
            {displayName}
          </span>
          <span className="text-muted-foreground shrink-0 text-[10px]">
            {timeAgo}
          </span>
        </div>
        <div className="mt-0.5 flex items-center justify-between gap-2">
          <p className="text-muted-foreground truncate text-xs">
            {conversation.last_message_text || t('noMessagesYet')}
          </p>
          <div className="flex shrink-0 items-center gap-1.5">
            {conversation.unread_count > 0 && (
              <span className="bg-primary text-primary-foreground flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold">
                {conversation.unread_count}
              </span>
            )}
            <span
              className={cn(
                'h-2 w-2 rounded-full',
                STATUS_COLORS[conversation.status]
              )}
              title={conversation.status}
            />
          </div>
        </div>
      </div>
    </button>
  );
}
