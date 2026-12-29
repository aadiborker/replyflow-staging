'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { formatDistanceToNow } from 'date-fns';
import { toast } from 'sonner';
import {
  Copy,
  ExternalLink,
  Loader2,
  MessageSquare,
  Package,
  RefreshCw,
  Search,
} from 'lucide-react';

import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useCan } from '@/hooks/use-can';
import { cn } from '@/lib/utils';

type ShipmentRow = {
  id: string;
  shop_domain: string;
  order_number: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  tracking_number: string | null;
  tracking_url: string | null;
  carrier: string | null;
  conversation_id: string | null;
  whatsapp_sent_at: string | null;
  source: string;
  created_at: string;
};

export default function OrdersPage() {
  const t = useTranslations('Orders.page');
  const canSync = useCan('edit-settings');
  const [shipments, setShipments] = useState<ShipmentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [search, setSearch] = useState('');

  const load = useCallback(async (q: string) => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      const res = await fetch(`/api/account/shopify/shipments?${params}`);
      const json = (await res.json().catch(() => null)) as {
        shipments?: ShipmentRow[];
        error?: string;
      } | null;
      if (!res.ok) {
        toast.error(json?.error ?? t('loadError'));
        return;
      }
      setShipments(json?.shipments ?? []);
    } catch {
      toast.error(t('loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load('');
  }, [load]);

  useEffect(() => {
    const handle = setTimeout(() => {
      void load(search);
    }, 300);
    return () => clearTimeout(handle);
  }, [search, load]);

  async function syncFromShopify() {
    setSyncing(true);
    try {
      const res = await fetch('/api/account/shopify/shipments', {
        method: 'POST',
      });
      const json = (await res.json().catch(() => null)) as {
        upserted?: number;
        error?: string;
      } | null;
      if (!res.ok) {
        toast.error(json?.error ?? t('syncError'));
        return;
      }
      toast.success(t('syncOk', { count: json?.upserted ?? 0 }));
      await load(search);
    } catch {
      toast.error(t('syncError'));
    } finally {
      setSyncing(false);
    }
  }

  async function copyText(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(t('copied'));
    } catch {
      toast.error(t('copyFailed'));
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            {t('title')}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('subtitle')}</p>
        </div>
        {canSync ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => void syncFromShopify()}
            disabled={syncing}
          >
            {syncing ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <RefreshCw className="size-4" />
            )}
            {t('syncButton')}
          </Button>
        ) : null}
      </div>

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('searchPlaceholder')}
          className="pl-9"
        />
      </div>

      <div className="overflow-hidden rounded-lg border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('colCustomer')}</TableHead>
              <TableHead>{t('colOrder')}</TableHead>
              <TableHead>{t('colTracking')}</TableHead>
              <TableHead>{t('colCarrier')}</TableHead>
              <TableHead>{t('colWhatsApp')}</TableHead>
              <TableHead className="w-[1%]">{t('colActions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                  <Loader2 className="mx-auto size-5 animate-spin" />
                </TableCell>
              </TableRow>
            ) : shipments.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-10 text-center">
                  <Package className="mx-auto mb-2 size-8 text-muted-foreground" />
                  <p className="text-sm text-muted-foreground">{t('empty')}</p>
                </TableCell>
              </TableRow>
            ) : (
              shipments.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    <div className="font-medium text-foreground">
                      {row.customer_name || t('unknownCustomer')}
                    </div>
                    {row.customer_phone ? (
                      <div className="text-xs text-muted-foreground">
                        {row.customer_phone}
                      </div>
                    ) : null}
                  </TableCell>
                  <TableCell className="font-mono text-sm">
                    {row.order_number || '—'}
                  </TableCell>
                  <TableCell>
                    {row.tracking_number ? (
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-sm">
                          {row.tracking_number}
                        </span>
                        <button
                          type="button"
                          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                          onClick={() => void copyText(row.tracking_number!)}
                          aria-label={t('copyTracking')}
                        >
                          <Copy className="size-3.5" />
                        </button>
                      </div>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                    {row.tracking_url ? (
                      <a
                        href={row.tracking_url}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-0.5 inline-flex items-center gap-1 text-xs text-primary-text hover:underline"
                      >
                        {t('trackLink')}
                        <ExternalLink className="size-3" />
                      </a>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {row.carrier || '—'}
                  </TableCell>
                  <TableCell>
                    <span
                      className={cn(
                        'text-xs',
                        row.whatsapp_sent_at
                          ? 'text-emerald-600'
                          : 'text-muted-foreground',
                      )}
                    >
                      {row.whatsapp_sent_at
                        ? formatDistanceToNow(new Date(row.whatsapp_sent_at), {
                            addSuffix: true,
                          })
                        : t('notSent')}
                    </span>
                  </TableCell>
                  <TableCell>
                    {row.conversation_id ? (
                      <Link
                        href={`/inbox?c=${row.conversation_id}`}
                        className={cn(
                          buttonVariants({ variant: 'ghost', size: 'sm' }),
                        )}
                      >
                        <MessageSquare className="size-4" />
                        {t('openChat')}
                      </Link>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
