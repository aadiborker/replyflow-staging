'use client';

import type { ReactNode } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import {
  Copy,
  Loader2,
  Pencil,
  Plus,
  ShoppingBag,
  Store,
  Trash2,
  Webhook,
} from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RequireRole } from '@/components/auth/require-role';
import { useAuth } from '@/hooks/use-auth';
import { cn } from '@/lib/utils';
import {
  WEBHOOK_EVENTS,
  WEBHOOK_EVENT_DESCRIPTIONS,
  type WebhookEvent,
} from '@/lib/webhooks/events';
import type { ApiWebhookEndpoint } from '@/lib/webhooks/endpoints';
import { SettingsPanelHead } from './settings-panel-head';
import { AbandonedRecoveryReport } from './woo-abandoned-recovery-report';

type CommercePanel = 'shopify' | 'woo';

type WooHubStats = {
  reminders_sent: number;
  recovered_count: number;
  complete_order_clicks: number;
};

function ThankYouSettings({ id, enabled, onEnabledChange, template, onTemplateChange, delay, onDelayChange }: {
  id: string;
  enabled: boolean;
  onEnabledChange: (value: boolean) => void;
  template: string;
  onTemplateChange: (value: string) => void;
  delay: string;
  onDelayChange: (value: string) => void;
}) {
  return <div className="space-y-3 rounded-md border p-3">
    <div className="flex items-center gap-2">
      <Checkbox id={`${id}-thank-you-enabled`} checked={enabled} onCheckedChange={value => onEnabledChange(value === true)} />
      <Label htmlFor={`${id}-thank-you-enabled`}>Send a thank-you follow-up</Label>
    </div>
    <p className="text-muted-foreground text-xs">The timer starts when WhatsApp confirms that the order-delivered message reached the customer.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-2"><Label htmlFor={`${id}-thank-you-template`}>Approved thank-you template</Label><Input id={`${id}-thank-you-template`} value={template} onChange={event => onTemplateChange(event.target.value)} placeholder="order_thank_you" disabled={!enabled} /></div>
      <div className="space-y-2"><Label htmlFor={`${id}-thank-you-delay`}>Send after (hours)</Label><Input id={`${id}-thank-you-delay`} type="number" min={1} max={720} value={delay} onChange={event => onDelayChange(event.target.value)} disabled={!enabled} /></div>
    </div>
    <p className="text-muted-foreground text-xs">Use an approved template with no body variables. You can add a feedback link to its body later.</p>
  </div>;
}

type ShopifyConnection = {
  id: string;
  shop_domain: string;
  scope: string | null;
  order_template_name: string | null;
  order_template_language: string;
  abandoned_template_name: string | null;
  abandoned_template_language: string;
  abandoned_delay_hours: number;
  shipped_template_name: string | null;
  out_for_delivery_template_name: string | null;
  delivered_template_name: string | null;
  thank_you_enabled: boolean;
  thank_you_template_name: string | null;
  thank_you_delay_hours: number;
  cancelled_template_name: string | null;
  payment_failed_template_name: string | null;
  webhook_id: string | null;
  created_at: string;
  updated_at: string;
};

type ShopifyCatalogueStatus = {
  status: 'disabled' | 'needsAccess' | 'pending' | 'ready' | 'retrying' | 'retryingWithCatalogue' | 'unavailable';
  syncedAt?: string | null;
};

type WooConnection = {
  id: string;
  store_url: string;
  order_template_name: string | null;
  order_template_language: string;
  shipped_template_name: string | null;
  delivered_template_name: string | null;
  thank_you_enabled: boolean;
  thank_you_template_name: string | null;
  thank_you_delay_hours: number;
  cancelled_template_name: string | null;
  abandoned_template_name: string | null;
  abandoned_template_language: string;
  abandoned_delay_hours: number;
  back_in_stock_template_name: string | null;
  back_in_stock_template_language: string;
  created_at: string;
  updated_at: string;
};

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function IntegrationsSettings() {
  const { canEditSettings } = useAuth();
  const t = useTranslations('Settings.integrations');
  const searchParams = useSearchParams();
  const router = useRouter();

  const [webhooks, setWebhooks] = useState<ApiWebhookEndpoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<ApiWebhookEndpoint | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const [shopifyConfigured, setShopifyConfigured] = useState(false);
  const [shopifyCatalogue, setShopifyCatalogue] = useState<ShopifyCatalogueStatus | null>(null);
  const [shopifyConnection, setShopifyConnection] =
    useState<ShopifyConnection | null>(null);
  const [shopDomain, setShopDomain] = useState('');
  const [templateName, setTemplateName] = useState('');
  const [templateLanguage, setTemplateLanguage] = useState('en');
  const [abandonedTemplateName, setAbandonedTemplateName] = useState('');
  const [abandonedTemplateLanguage, setAbandonedTemplateLanguage] =
    useState('en');
  const [abandonedDelayHours, setAbandonedDelayHours] = useState('10');
  const [shippedTemplateName, setShippedTemplateName] = useState('order_shipped');
  const [outForDeliveryTemplateName, setOutForDeliveryTemplateName] =
    useState('out_for_delivery');
  const [deliveredTemplateName, setDeliveredTemplateName] =
    useState('order_delivered');
  const [shopifyThankYouEnabled, setShopifyThankYouEnabled] = useState(false);
  const [shopifyThankYouTemplate, setShopifyThankYouTemplate] = useState('');
  const [shopifyThankYouDelay, setShopifyThankYouDelay] = useState('24');
  const [cancelledTemplateName, setCancelledTemplateName] =
    useState('order_cancelled');
  const [paymentFailedTemplateName, setPaymentFailedTemplateName] =
    useState('payment_failed');
  const [shopifyConnecting, setShopifyConnecting] = useState(false);
  const [shopifyDisconnecting, setShopifyDisconnecting] = useState(false);
  const [shopifySaving, setShopifySaving] = useState(false);
  const [shopifyProcessingAbandoned, setShopifyProcessingAbandoned] =
    useState(false);

  const [wooConnection, setWooConnection] = useState<WooConnection | null>(
    null,
  );
  const [wooWebhookUrl, setWooWebhookUrl] = useState('');
  const [wooWebhookSecret, setWooWebhookSecret] = useState('');
  const [wooStoreUrl, setWooStoreUrl] = useState('');
  const [wooConsumerKey, setWooConsumerKey] = useState('');
  const [wooConsumerSecret, setWooConsumerSecret] = useState('');
  const [wooTemplateName, setWooTemplateName] = useState('order_confirmation');
  const [wooTemplateLanguage, setWooTemplateLanguage] = useState('en');
  const [wooShippedTemplateName, setWooShippedTemplateName] = useState('');
  const [wooDeliveredTemplateName, setWooDeliveredTemplateName] =
    useState('order_delivered');
  const [wooThankYouEnabled, setWooThankYouEnabled] = useState(false);
  const [wooThankYouTemplate, setWooThankYouTemplate] = useState('');
  const [wooThankYouDelay, setWooThankYouDelay] = useState('24');
  const [wooCancelledTemplateName, setWooCancelledTemplateName] =
    useState('order_cancelled');
  const [wooAbandonedTemplateName, setWooAbandonedTemplateName] =
    useState('abandoned_cart');
  const [wooAbandonedTemplateLanguage, setWooAbandonedTemplateLanguage] =
    useState('en');
  const [wooAbandonedDelayHours, setWooAbandonedDelayHours] = useState('0');
  const [wooAbandonedWebhookUrl, setWooAbandonedWebhookUrl] = useState('');
  const [wooBackInStockWebhookUrl, setWooBackInStockWebhookUrl] = useState('');
  const [wooBackInStockTemplateName, setWooBackInStockTemplateName] = useState('');
  const [wooBackInStockLanguage, setWooBackInStockLanguage] = useState('en');
  const [wooConnecting, setWooConnecting] = useState(false);
  const [wooDisconnecting, setWooDisconnecting] = useState(false);
  const [wooSaving, setWooSaving] = useState(false);
  const [commercePanel, setCommercePanel] = useState<CommercePanel>('woo');
  const commerceDefaultedRef = useRef(false);
  const [wooHubStats, setWooHubStats] = useState<WooHubStats | null>(null);

  const load = useCallback(async () => {
    try {
      const [webhooksRes, shopifyRes, wooRes] = await Promise.all([
        fetch('/api/account/webhooks', { cache: 'no-store' }),
        fetch('/api/account/shopify', { cache: 'no-store' }),
        fetch('/api/account/woocommerce', { cache: 'no-store' }),
      ]);

      if (!webhooksRes.ok) {
        const payload = await webhooksRes.json().catch(() => ({}));
        toast.error(payload.error || t('loadFailed'));
      } else {
        const data = (await webhooksRes.json()) as {
          webhooks: ApiWebhookEndpoint[];
        };
        setWebhooks(data.webhooks);
      }

      if (!shopifyRes.ok) {
        const payload = await shopifyRes.json().catch(() => ({}));
        toast.error(payload.error || t('shopifyLoadFailed'));
      } else {
        const data = (await shopifyRes.json()) as {
          configured: boolean;
          connection: ShopifyConnection | null;
          catalogue?: ShopifyCatalogueStatus | null;
        };
        setShopifyConfigured(data.configured);
        setShopifyConnection(data.connection);
        setShopifyCatalogue(data.catalogue ?? null);
        if (data.connection?.order_template_name) {
          setTemplateName(data.connection.order_template_name);
        }
        if (data.connection?.order_template_language) {
          setTemplateLanguage(data.connection.order_template_language);
        }
        if (data.connection?.abandoned_template_name) {
          setAbandonedTemplateName(data.connection.abandoned_template_name);
        }
        if (data.connection?.abandoned_template_language) {
          setAbandonedTemplateLanguage(
            data.connection.abandoned_template_language,
          );
        }
        if (typeof data.connection?.abandoned_delay_hours === 'number') {
          setAbandonedDelayHours(String(data.connection.abandoned_delay_hours));
        }
        if (data.connection?.shipped_template_name) {
          setShippedTemplateName(data.connection.shipped_template_name);
        }
        if (data.connection?.out_for_delivery_template_name) {
          setOutForDeliveryTemplateName(
            data.connection.out_for_delivery_template_name,
          );
        }
        if (data.connection?.delivered_template_name) {
          setDeliveredTemplateName(data.connection.delivered_template_name);
        }
        setShopifyThankYouEnabled(data.connection?.thank_you_enabled ?? false);
        setShopifyThankYouTemplate(data.connection?.thank_you_template_name ?? '');
        setShopifyThankYouDelay(String(data.connection?.thank_you_delay_hours ?? 24));
        if (data.connection?.cancelled_template_name) {
          setCancelledTemplateName(data.connection.cancelled_template_name);
        }
        if (data.connection?.payment_failed_template_name) {
          setPaymentFailedTemplateName(
            data.connection.payment_failed_template_name,
          );
        }
      }

      if (!wooRes.ok) {
        const payload = await wooRes.json().catch(() => ({}));
        toast.error(payload.error || t('wooLoadFailed'));
      } else {
        const data = (await wooRes.json()) as {
          connection: WooConnection | null;
          webhook_url?: string;
          abandoned_webhook_url?: string | null;
          back_in_stock_webhook_url?: string | null;
        };
        setWooConnection(data.connection);
        setWooWebhookUrl(data.webhook_url ?? '');
        setWooAbandonedWebhookUrl(data.abandoned_webhook_url ?? '');
        setWooBackInStockWebhookUrl(data.back_in_stock_webhook_url ?? '');
        setWooBackInStockTemplateName(data.connection?.back_in_stock_template_name ?? '');
        setWooBackInStockLanguage(data.connection?.back_in_stock_template_language ?? 'en');
        setWooShippedTemplateName(data.connection?.shipped_template_name ?? '');
        setWooDeliveredTemplateName(data.connection?.delivered_template_name ?? 'order_delivered');
        setWooThankYouEnabled(data.connection?.thank_you_enabled ?? false);
        setWooThankYouTemplate(data.connection?.thank_you_template_name ?? '');
        setWooThankYouDelay(String(data.connection?.thank_you_delay_hours ?? 24));
        setWooCancelledTemplateName(data.connection?.cancelled_template_name ?? 'order_cancelled');
        setWooAbandonedTemplateName(
          data.connection?.abandoned_template_name ?? 'abandoned_cart',
        );
        setWooAbandonedTemplateLanguage(
          data.connection?.abandoned_template_language ?? 'en',
        );
        setWooAbandonedDelayHours(
          String(
            typeof data.connection?.abandoned_delay_hours === 'number'
              ? data.connection.abandoned_delay_hours
              : 0,
          ),
        );
        if (data.connection?.store_url) {
          setWooStoreUrl(data.connection.store_url);
        }
        if (data.connection?.order_template_name) {
          setWooTemplateName(data.connection.order_template_name);
        }
        if (data.connection?.order_template_language) {
          setWooTemplateLanguage(data.connection.order_template_language);
        }
        if (data.connection?.delivered_template_name) {
          setWooDeliveredTemplateName(data.connection.delivered_template_name);
        }
        if (data.connection?.cancelled_template_name) {
          setWooCancelledTemplateName(data.connection.cancelled_template_name);
        }
      }
    } catch (err) {
      console.error('[IntegrationsSettings] load error:', err);
      toast.error(t('networkError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (loading || commerceDefaultedRef.current) return;
    commerceDefaultedRef.current = true;
    if (wooConnection) {
      setCommercePanel('woo');
    } else if (shopifyConnection) {
      setCommercePanel('shopify');
    } else {
      setCommercePanel('woo');
    }
  }, [loading, shopifyConnection, wooConnection]);

  useEffect(() => {
    if (searchParams.get('shopify') === 'connected') {
      setCommercePanel('shopify');
    }
  }, [searchParams]);

  useEffect(() => {
    if (!wooConnection) {
      setWooHubStats(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(
          '/api/account/woocommerce/abandoned-recovery?days=7',
          { cache: 'no-store' },
        );
        const json = (await res.json().catch(() => ({}))) as {
          totals?: WooHubStats;
        };
        if (!cancelled && res.ok && json.totals) {
          setWooHubStats({
            reminders_sent: json.totals.reminders_sent ?? 0,
            recovered_count: json.totals.recovered_count ?? 0,
            complete_order_clicks: json.totals.complete_order_clicks ?? 0,
          });
        }
      } catch {
        if (!cancelled) setWooHubStats(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [wooConnection]);

  useEffect(() => {
    const status = searchParams.get('shopify');
    if (!status) return;
    if (status === 'connected') {
      toast.success(t('shopifyConnectSuccess'));
      void load();
    } else if (status === 'error') {
      toast.error(t('shopifyConnectFailed'));
    }
    // Drop OAuth query flags so Settings rail navigation stays clean.
    router.replace('/settings?tab=integrations', { scroll: false });
  }, [searchParams, t, load, router]);

  function handleConnectShopify() {
    const shop = shopDomain.trim();
    if (!shop) {
      toast.error(t('shopifyShopRequired'));
      return;
    }
    const tmpl = templateName.trim();
    if (!tmpl) {
      toast.error(t('shopifyTemplateRequired'));
      return;
    }
    setShopifyConnecting(true);
    const params = new URLSearchParams({
      shop,
      template_name: tmpl,
      template_language: templateLanguage.trim() || 'en',
      abandoned_template_name: abandonedTemplateName.trim(),
      abandoned_template_language: abandonedTemplateLanguage.trim() || 'en',
      abandoned_delay_hours: abandonedDelayHours.trim() || '10',
    });
    window.location.href = `/api/shopify/install?${params.toString()}`;
  }

  async function handleSaveShopifySettings() {
    setShopifySaving(true);
    try {
      const delay = Math.floor(Number(abandonedDelayHours));
      const res = await fetch('/api/account/shopify', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_template_name: templateName.trim() || undefined,
          order_template_language: templateLanguage.trim() || 'en',
          abandoned_template_name: abandonedTemplateName.trim(),
          abandoned_template_language:
            abandonedTemplateLanguage.trim() || 'en',
          abandoned_delay_hours: Number.isFinite(delay) ? delay : 10,
          shipped_template_name: shippedTemplateName.trim(),
          out_for_delivery_template_name: outForDeliveryTemplateName.trim(),
          delivered_template_name: deliveredTemplateName.trim(),
          thank_you_enabled: shopifyThankYouEnabled,
          thank_you_template_name: shopifyThankYouTemplate.trim(),
          thank_you_delay_hours: Number(shopifyThankYouDelay),
          cancelled_template_name: cancelledTemplateName.trim(),
          payment_failed_template_name: paymentFailedTemplateName.trim(),
          reregister_webhooks: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || t('shopifySaveFailed'));
        return;
      }
      setShopifyConnection(data.connection as ShopifyConnection);
      toast.success(t('shopifySaveSuccess'));
    } catch (err) {
      console.error('[IntegrationsSettings] shopify save:', err);
      toast.error(t('networkError'));
    } finally {
      setShopifySaving(false);
    }
  }

  async function handleProcessAbandonedNow() {
    setShopifyProcessingAbandoned(true);
    try {
      const res = await fetch('/api/account/shopify/process-abandoned', {
        method: 'POST',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || t('shopifyProcessAbandonedFailed'));
        return;
      }
      const sent = typeof data.sent === 'number' ? data.sent : 0;
      const skipped = typeof data.skipped === 'number' ? data.skipped : 0;
      toast.success(
        t('shopifyProcessAbandonedSuccess', { sent, skipped }),
      );
    } catch (err) {
      console.error('[IntegrationsSettings] process abandoned:', err);
      toast.error(t('networkError'));
    } finally {
      setShopifyProcessingAbandoned(false);
    }
  }

  async function handleDisconnectShopify() {
    setShopifyDisconnecting(true);
    try {
      const res = await fetch('/api/account/shopify', { method: 'DELETE' });
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        toast.error(payload.error || t('shopifyDisconnectFailed'));
        return;
      }
      toast.success(t('shopifyDisconnectSuccess'));
      setShopifyConnection(null);
    } catch (err) {
      console.error('[IntegrationsSettings] shopify disconnect:', err);
      toast.error(t('networkError'));
    } finally {
      setShopifyDisconnecting(false);
    }
  }

  async function handleConnectWoo() {
    if (!wooStoreUrl.trim()) {
      toast.error(t('wooStoreRequired'));
      return;
    }
    if (!wooConsumerKey.trim() || !wooConsumerSecret.trim()) {
      toast.error(t('wooKeysRequired'));
      return;
    }
    if (!wooWebhookSecret.trim()) {
      toast.error(t('wooWebhookSecretRequired'));
      return;
    }
    setWooConnecting(true);
    try {
      const res = await fetch('/api/account/woocommerce', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          store_url: wooStoreUrl.trim(),
          consumer_key: wooConsumerKey.trim(),
          consumer_secret: wooConsumerSecret.trim(),
          webhook_secret: wooWebhookSecret.trim(),
          order_template_name: wooTemplateName.trim(),
          order_template_language: wooTemplateLanguage.trim() || 'en',
          shipped_template_name: wooShippedTemplateName.trim(),
          delivered_template_name: wooDeliveredTemplateName.trim(),
          thank_you_enabled: wooThankYouEnabled,
          thank_you_template_name: wooThankYouTemplate.trim(),
          thank_you_delay_hours: Number(wooThankYouDelay),
          cancelled_template_name: wooCancelledTemplateName.trim(),
          back_in_stock_template_name: wooBackInStockTemplateName.trim(),
          back_in_stock_template_language: wooBackInStockLanguage.trim() || 'en',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || t('wooConnectFailed'));
        return;
      }
      setWooConnection(data.connection as WooConnection);
      setWooWebhookUrl(data.webhook_url || '');
      setWooAbandonedWebhookUrl(
        typeof data.abandoned_webhook_url === 'string'
          ? data.abandoned_webhook_url
          : '',
      );
      setWooBackInStockWebhookUrl(data.back_in_stock_webhook_url || '');
      setWooConsumerKey('');
      setWooConsumerSecret('');
      toast.success(t('wooConnectSuccess'));
    } catch (err) {
      console.error('[IntegrationsSettings] woo connect:', err);
      toast.error(t('networkError'));
    } finally {
      setWooConnecting(false);
    }
  }

  async function handleSaveWooSettings() {
    setWooSaving(true);
    try {
      const res = await fetch('/api/account/woocommerce', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          order_template_name: wooTemplateName.trim() || undefined,
          order_template_language: wooTemplateLanguage.trim() || 'en',
          shipped_template_name: wooShippedTemplateName.trim(),
          delivered_template_name: wooDeliveredTemplateName.trim(),
          thank_you_enabled: wooThankYouEnabled,
          thank_you_template_name: wooThankYouTemplate.trim(),
          thank_you_delay_hours: Number(wooThankYouDelay),
          cancelled_template_name: wooCancelledTemplateName.trim(),
          back_in_stock_template_name: wooBackInStockTemplateName.trim(),
          back_in_stock_template_language: wooBackInStockLanguage.trim() || 'en',
          abandoned_template_name: wooAbandonedTemplateName.trim(),
          abandoned_template_language:
            wooAbandonedTemplateLanguage.trim() || 'en',
          // Send on the plugin webhook (same as order webhooks); no extra delay.
          abandoned_delay_hours: 0,
          ...(wooWebhookSecret.trim()
            ? { webhook_secret: wooWebhookSecret.trim() }
            : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || t('wooSaveFailed'));
        return;
      }
      setWooConnection(data.connection as WooConnection);
      if (typeof data.abandoned_webhook_url === 'string') {
        setWooAbandonedWebhookUrl(data.abandoned_webhook_url);
      }
      if (typeof data.back_in_stock_webhook_url === 'string') {
        setWooBackInStockWebhookUrl(data.back_in_stock_webhook_url);
      }
      toast.success(t('wooSaveSuccess'));
    } catch (err) {
      console.error('[IntegrationsSettings] woo save:', err);
      toast.error(t('networkError'));
    } finally {
      setWooSaving(false);
    }
  }

  async function copyWooValue(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(t('wooCopySuccess'));
    } catch {
      toast.error(t('networkError'));
    }
  }

  async function handleDisconnectWoo() {
    setWooDisconnecting(true);
    try {
      const res = await fetch('/api/account/woocommerce', { method: 'DELETE' });
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        toast.error(payload.error || t('wooDisconnectFailed'));
        return;
      }
      toast.success(t('wooDisconnectSuccess'));
      setWooConnection(null);
      setWooWebhookUrl('');
      setWooAbandonedWebhookUrl('');
      setWooWebhookSecret('');
      setWooConsumerKey('');
      setWooConsumerSecret('');
    } catch (err) {
      console.error('[IntegrationsSettings] woo disconnect:', err);
      toast.error(t('networkError'));
    } finally {
      setWooDisconnecting(false);
    }
  }

  async function handleDelete(endpoint: ApiWebhookEndpoint) {
    setDeleting(endpoint.id);
    try {
      const res = await fetch(`/api/account/webhooks/${endpoint.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        toast.error(payload.error || t('deleteFailed'));
        return;
      }
      toast.success(t('deleteSuccess'));
      setWebhooks((prev) => prev.filter((w) => w.id !== endpoint.id));
    } catch (err) {
      console.error('[IntegrationsSettings] delete error:', err);
      toast.error(t('networkError'));
    } finally {
      setDeleting(null);
    }
  }

  async function handleToggle(endpoint: ApiWebhookEndpoint) {
    try {
      const res = await fetch(`/api/account/webhooks/${endpoint.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: !endpoint.is_active }),
      });
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        toast.error(payload.error || t('updateFailed'));
        return;
      }
      const data = (await res.json()) as { webhook: ApiWebhookEndpoint };
      setWebhooks((prev) =>
        prev.map((w) => (w.id === endpoint.id ? data.webhook : w)),
      );
    } catch (err) {
      toast.error(t('networkError'));
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="text-primary-text size-6 animate-spin" />
      </div>
    );
  }

  return (
    <section className="animate-in fade-in-50 space-y-8 duration-200">
      <SettingsPanelHead
        title={t('title')}
        description={t('description')}
      />

      <Card>
        <CardContent className="space-y-3 p-4">
          <h3 className="text-sm font-medium text-foreground">
            {t('crmTitle')}
          </h3>
          <p className="text-sm text-muted-foreground">{t('crmDesc')}</p>
          <ul className="text-sm text-muted-foreground list-disc space-y-1 pl-5">
            <li>{t('crmStep1')}</li>
            <li>{t('crmStep2')}</li>
            <li>{t('crmStep3')}</li>
          </ul>
          <div className="flex flex-wrap gap-2 pt-1">
            <Link
              href="/settings?tab=api"
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              {t('openApiKeys')}
            </Link>
          </div>
        </CardContent>
      </Card>

      <div className="space-y-4">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-foreground">
            {t('commerceHubTitle')}
          </h3>
          <p className="text-sm text-muted-foreground">{t('commerceHubDesc')}</p>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <button
            type="button"
            onClick={() => setCommercePanel('shopify')}
            className={cn(
              'rounded-xl border bg-card p-4 text-left transition-colors',
              'hover:border-primary/40 hover:bg-muted/30',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              commercePanel === 'shopify' &&
                'border-primary bg-primary-soft/40 ring-1 ring-primary/25',
            )}
          >
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-text">
                <ShoppingBag className="size-4" />
              </span>
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-foreground">
                    {t('shopifyTitle')}
                  </span>
                  <Badge variant={shopifyConnection ? 'default' : 'secondary'}>
                    {shopifyConnection
                      ? t('shopifyConnectedBadge')
                      : t('shopifyDisconnectedBadge')}
                  </Badge>
                </div>
                <p className="truncate text-xs text-muted-foreground">
                  {shopifyConnection
                    ? shopifyConnection.shop_domain
                    : t('shopifyDisconnectedBadge')}
                </p>
                {shopifyConnection && shopifyCatalogue ? (
                  <p className="text-xs text-muted-foreground">
                    {t('shopifyCatalogueTitle')}:{' '}
                    {t(`shopifyCatalogueStatus.${shopifyCatalogue.status}`)}
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground line-clamp-2">
                    {t('shopifyDesc')}
                  </p>
                )}
                <span className="inline-flex text-xs font-medium text-primary-text">
                  {shopifyConnection ? t('commerceManage') : t('commerceConnect')}
                </span>
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setCommercePanel('woo')}
            className={cn(
              'rounded-xl border bg-card p-4 text-left transition-colors',
              'hover:border-primary/40 hover:bg-muted/30',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              commercePanel === 'woo' &&
                'border-primary bg-primary-soft/40 ring-1 ring-primary/25',
            )}
          >
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-text">
                <Store className="size-4" />
              </span>
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-foreground">
                    {t('wooTitle')}
                  </span>
                  <Badge variant={wooConnection ? 'default' : 'secondary'}>
                    {wooConnection
                      ? t('wooConnectedBadge')
                      : t('wooDisconnectedBadge')}
                  </Badge>
                </div>
                <p className="truncate text-xs text-muted-foreground">
                  {wooConnection
                    ? wooConnection.store_url
                    : t('wooDisconnectedBadge')}
                </p>
                {wooConnection && wooHubStats ? (
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <span>
                      {t('wooRecoverySent')}:{' '}
                      <span className="font-medium text-foreground tabular-nums">
                        {wooHubStats.reminders_sent}
                      </span>
                    </span>
                    <span>
                      {t('wooRecoveryRecovered')}:{' '}
                      <span className="font-medium text-foreground tabular-nums">
                        {wooHubStats.recovered_count}
                      </span>
                    </span>
                    <span>
                      {t('wooRecoveryCompleteOrderClicks')}:{' '}
                      <span className="font-medium text-foreground tabular-nums">
                        {wooHubStats.complete_order_clicks}
                      </span>
                    </span>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground line-clamp-2">
                    {t('wooDesc')}
                  </p>
                )}
                <span className="inline-flex text-xs font-medium text-primary-text">
                  {wooConnection ? t('commerceManage') : t('commerceConnect')}
                </span>
              </div>
            </div>
          </button>
        </div>

      {commercePanel === 'shopify' ? (
      <Card>
        <CardContent className="space-y-4 p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-text">
              <ShoppingBag className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-foreground">
                  {t('shopifyTitle')}
                </h3>
                <Badge variant={shopifyConnection ? 'default' : 'secondary'}>
                  {shopifyConnection
                    ? t('shopifyConnectedBadge')
                    : t('shopifyDisconnectedBadge')}
                </Badge>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                {t('shopifyDesc')}
              </p>
            </div>
          </div>

          {!shopifyConfigured ? (
            <p className="text-sm text-muted-foreground">
              {t('shopifyNotConfigured')}
            </p>
          ) : shopifyConnection ? (
            <div className="space-y-4">
              <p className="text-sm text-foreground">
                {t('shopifyConnected', { shop: shopifyConnection.shop_domain })}
              </p>
              {shopifyCatalogue && (
                <div className="space-y-1 rounded-md border px-3 py-2 text-sm">
                  <h4 className="font-medium">{t('shopifyCatalogueTitle')}</h4>
                  <p className="text-muted-foreground">
                    {t(`shopifyCatalogueStatus.${shopifyCatalogue.status}`)}
                  </p>
                  {shopifyCatalogue.syncedAt && (
                    <p className="text-muted-foreground">
                      {t('shopifyCatalogueLastSync', {
                        date: new Intl.DateTimeFormat('en-IN', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                          timeZone: 'Asia/Kolkata',
                        }).format(new Date(shopifyCatalogue.syncedAt)),
                      })}
                    </p>
                  )}
                </div>
              )}
              <RequireRole min="admin">
                <div className="space-y-3">
                  <div className="space-y-2">
                    <Label htmlFor="shopify-template-connected">
                      {t('shopifyTemplateLabel')}
                    </Label>
                    <Input
                      id="shopify-template-connected"
                      value={templateName}
                      onChange={(e) => setTemplateName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="shopify-abandoned-connected">
                      {t('shopifyAbandonedTemplateLabel')}
                    </Label>
                    <Input
                      id="shopify-abandoned-connected"
                      placeholder={t('shopifyAbandonedTemplatePlaceholder')}
                      value={abandonedTemplateName}
                      onChange={(e) => setAbandonedTemplateName(e.target.value)}
                    />
                    <p className="text-muted-foreground text-xs">
                      {t.raw('shopifyAbandonedTemplateHint')}
                    </p>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="shopify-delay-connected">
                      {t('shopifyAbandonedDelayLabel')}
                    </Label>
                    <Input
                      id="shopify-delay-connected"
                      type="number"
                      min={0}
                      max={168}
                      value={abandonedDelayHours}
                      onChange={(e) => setAbandonedDelayHours(e.target.value)}
                    />
                    <p className="text-muted-foreground text-xs">
                      {t('shopifyAbandonedDelayHint')}
                    </p>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="shopify-shipped">
                      {t('shopifyShippedTemplateLabel')}
                    </Label>
                    <Input
                      id="shopify-shipped"
                      placeholder="order_shipped"
                      value={shippedTemplateName}
                      onChange={(e) => setShippedTemplateName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="shopify-ofd">
                      {t('shopifyOutForDeliveryTemplateLabel')}
                    </Label>
                    <Input
                      id="shopify-ofd"
                      placeholder="out_for_delivery"
                      value={outForDeliveryTemplateName}
                      onChange={(e) =>
                        setOutForDeliveryTemplateName(e.target.value)
                      }
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="shopify-delivered">
                      {t('shopifyDeliveredTemplateLabel')}
                    </Label>
                    <Input
                      id="shopify-delivered"
                      placeholder="order_delivered"
                      value={deliveredTemplateName}
                      onChange={(e) => setDeliveredTemplateName(e.target.value)}
                    />
                  </div>
                  <ThankYouSettings
                    id="shopify"
                    enabled={shopifyThankYouEnabled}
                    onEnabledChange={setShopifyThankYouEnabled}
                    template={shopifyThankYouTemplate}
                    onTemplateChange={setShopifyThankYouTemplate}
                    delay={shopifyThankYouDelay}
                    onDelayChange={setShopifyThankYouDelay}
                  />
                  <div className="space-y-2">
                    <Label htmlFor="shopify-cancelled">
                      {t('shopifyCancelledTemplateLabel')}
                    </Label>
                    <Input
                      id="shopify-cancelled"
                      placeholder="order_cancelled"
                      value={cancelledTemplateName}
                      onChange={(e) => setCancelledTemplateName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="shopify-payfail">
                      {t('shopifyPaymentFailedTemplateLabel')}
                    </Label>
                    <Input
                      id="shopify-payfail"
                      placeholder="payment_failed"
                      value={paymentFailedTemplateName}
                      onChange={(e) =>
                        setPaymentFailedTemplateName(e.target.value)
                      }
                    />
                    <p className="text-muted-foreground text-xs">
                      {t.raw('shopifyLifecycleTemplatesHint')}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      onClick={() => void handleSaveShopifySettings()}
                      disabled={shopifySaving}
                    >
                      {shopifySaving ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : null}
                      {shopifySaving ? t('shopifySaving') : t('shopifySave')}
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => void handleProcessAbandonedNow()}
                      disabled={shopifyProcessingAbandoned}
                    >
                      {shopifyProcessingAbandoned ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : null}
                      {shopifyProcessingAbandoned
                        ? t('shopifyProcessAbandonedRunning')
                        : t('shopifyProcessAbandoned')}
                    </Button>
                    <Button
                      variant="outline"
                      size="default"
                      onClick={() => void handleDisconnectShopify()}
                      disabled={shopifyDisconnecting}
                      className="border-red-500/40 bg-red-500/10 text-red-700 hover:border-red-500/60 hover:bg-red-500/20 hover:text-red-700"
                    >
                      {shopifyDisconnecting ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Trash2 className="size-4" />
                      )}
                      {shopifyDisconnecting
                        ? t('shopifyDisconnecting')
                        : t('shopifyDisconnect')}
                    </Button>
                  </div>
                  <p className="text-muted-foreground text-xs">
                    {t('shopifyReconnectHint')}
                  </p>
                  <p className="text-muted-foreground text-xs">
                    {t('shopifyCronHint')}
                  </p>
                  <AbandonedRecoveryReport platform="shopify" />
                </div>
              </RequireRole>
            </div>
          ) : (
            <RequireRole min="admin">
              <div className="space-y-3">
                <div className="space-y-2">
                  <Label htmlFor="shopify-shop">{t('shopifyShopLabel')}</Label>
                  <Input
                    id="shopify-shop"
                    placeholder={t('shopifyShopPlaceholder')}
                    value={shopDomain}
                    onChange={(e) => setShopDomain(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="shopify-template">
                    {t('shopifyTemplateLabel')}
                  </Label>
                  <Input
                    id="shopify-template"
                    placeholder={t('shopifyTemplatePlaceholder')}
                    value={templateName}
                    onChange={(e) => setTemplateName(e.target.value)}
                  />
                  <p className="text-muted-foreground text-xs">
                    {t.raw('shopifyTemplateHint')}
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="shopify-lang">
                    {t('shopifyLanguageLabel')}
                  </Label>
                  <Input
                    id="shopify-lang"
                    placeholder={t('shopifyLanguagePlaceholder')}
                    value={templateLanguage}
                    onChange={(e) => setTemplateLanguage(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="shopify-abandoned">
                    {t('shopifyAbandonedTemplateLabel')}
                  </Label>
                  <Input
                    id="shopify-abandoned"
                    placeholder={t('shopifyAbandonedTemplatePlaceholder')}
                    value={abandonedTemplateName}
                    onChange={(e) => setAbandonedTemplateName(e.target.value)}
                  />
                  <p className="text-muted-foreground text-xs">
                    {t.raw('shopifyAbandonedTemplateHint')}
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="shopify-delay">
                    {t('shopifyAbandonedDelayLabel')}
                  </Label>
                  <Input
                    id="shopify-delay"
                    type="number"
                    min={0}
                    max={168}
                    value={abandonedDelayHours}
                    onChange={(e) => setAbandonedDelayHours(e.target.value)}
                  />
                  <p className="text-muted-foreground text-xs">
                    {t('shopifyAbandonedDelayHint')}
                  </p>
                </div>
                <Button
                  onClick={handleConnectShopify}
                  disabled={shopifyConnecting || !canEditSettings}
                >
                  {shopifyConnecting ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : null}
                  {shopifyConnecting
                    ? t('shopifyConnecting')
                    : t('shopifyConnect')}
                </Button>
              </div>
            </RequireRole>
          )}
        </CardContent>
      </Card>
      ) : null}

      {commercePanel === 'woo' ? (
      <Card>
        <CardContent className="space-y-4 p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-text">
              <Store className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-foreground">
                  {t('wooTitle')}
                </h3>
                <Badge variant={wooConnection ? 'default' : 'secondary'}>
                  {wooConnection
                    ? t('wooConnectedBadge')
                    : t('wooDisconnectedBadge')}
                </Badge>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">{t('wooDesc')}</p>
            </div>
          </div>

          {wooConnection ? (
            <div className="space-y-4">
              <p className="text-sm text-foreground">
                {t('wooConnected', { store: wooConnection.store_url })}
              </p>
              <AbandonedRecoveryReport platform="woocommerce" />
              <div className="space-y-3 rounded-md border p-3">
                <p className="text-sm font-medium">{t('wooManualWebhookTitle')}</p>
                <p className="text-xs text-muted-foreground">{t('wooManualWebhookInstructions')}</p>
                {wooWebhookUrl && (
                  <div className="space-y-1">
                    <Label htmlFor="woo-webhook-url">{t('wooDeliveryUrl')}</Label>
                    <div className="flex gap-2">
                      <Input id="woo-webhook-url" readOnly value={wooWebhookUrl} />
                      <Button type="button" variant="outline" onClick={() => void copyWooValue(wooWebhookUrl)}><Copy className="size-4" /></Button>
                    </div>
                  </div>
                )}
                <div className="space-y-1">
                  <Label htmlFor="woo-webhook-secret">{t('wooWebhookSecret')}</Label>
                  <div className="flex gap-2">
                    <Input
                      id="woo-webhook-secret"
                      type="password"
                      placeholder={t('wooWebhookSecretPlaceholder')}
                      value={wooWebhookSecret}
                      onChange={(e) => setWooWebhookSecret(e.target.value)}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!wooWebhookSecret.trim()}
                      onClick={() => void copyWooValue(wooWebhookSecret)}
                    >
                      <Copy className="size-4" />
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">{t('wooWebhookSecretHint')}</p>
                </div>
              </div>
              <RequireRole min="admin">
                <div className="space-y-3">
                  <div className="space-y-2">
                    <Label htmlFor="woo-template-connected">
                      {t('wooTemplateLabel')}
                    </Label>
                    <Input
                      id="woo-template-connected"
                      value={wooTemplateName}
                      onChange={(e) => setWooTemplateName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="woo-language-connected">
                      {t('wooLanguageLabel')}
                    </Label>
                    <Input
                      id="woo-language-connected"
                      value={wooTemplateLanguage}
                      onChange={(e) => setWooTemplateLanguage(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="woo-shipped">
                      {t('wooShippedTemplateLabel')}
                    </Label>
                    <Input
                      id="woo-shipped"
                      placeholder="order_shipped"
                      value={wooShippedTemplateName}
                      onChange={(e) => setWooShippedTemplateName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="woo-delivered">
                      {t('wooDeliveredTemplateLabel')}
                    </Label>
                    <Input
                      id="woo-delivered"
                      placeholder="order_delivered"
                      value={wooDeliveredTemplateName}
                      onChange={(e) =>
                        setWooDeliveredTemplateName(e.target.value)
                      }
                    />
                  </div>
                  <ThankYouSettings
                    id="woocommerce"
                    enabled={wooThankYouEnabled}
                    onEnabledChange={setWooThankYouEnabled}
                    template={wooThankYouTemplate}
                    onTemplateChange={setWooThankYouTemplate}
                    delay={wooThankYouDelay}
                    onDelayChange={setWooThankYouDelay}
                  />
                  <div className="space-y-2">
                    <Label htmlFor="woo-cancelled">
                      {t('wooCancelledTemplateLabel')}
                    </Label>
                    <Input
                      id="woo-cancelled"
                      placeholder="order_cancelled"
                      value={wooCancelledTemplateName}
                      onChange={(e) =>
                        setWooCancelledTemplateName(e.target.value)
                      }
                    />
                  </div>
                  <p className="text-muted-foreground text-xs">
                    {t('wooStatusTemplateHint')}
                  </p>
                  <div className="space-y-3 rounded-md border p-3">
                    <p className="text-sm font-medium">Back in stock WhatsApp notification</p>
                    <p className="text-muted-foreground text-xs">
                      Create a WooCommerce webhook with the topic “Subscriber upon Mailsent Status (Back In Stock)”. Use the same webhook secret as this connection. The approved template needs two body variables and a dynamic View Product URL button.
                    </p>
                    {wooBackInStockWebhookUrl ? (
                      <div className="space-y-1">
                        <Label htmlFor="woo-back-in-stock-webhook-url">Delivery URL</Label>
                        <div className="flex gap-2">
                          <Input id="woo-back-in-stock-webhook-url" readOnly value={wooBackInStockWebhookUrl} />
                          <Button type="button" variant="outline" onClick={() => void copyWooValue(wooBackInStockWebhookUrl)}><Copy className="size-4" /></Button>
                        </div>
                      </div>
                    ) : null}
                    <div className="space-y-1">
                      <Label htmlFor="woo-back-in-stock-template">Template name</Label>
                      <Input id="woo-back-in-stock-template" placeholder="Enter your approved template name" value={wooBackInStockTemplateName} onChange={(e) => setWooBackInStockTemplateName(e.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="woo-back-in-stock-language">Template language</Label>
                      <Input id="woo-back-in-stock-language" value={wooBackInStockLanguage} onChange={(e) => setWooBackInStockLanguage(e.target.value)} />
                    </div>
                  </div>
                  <div className="space-y-3 rounded-md border p-3">
                    <p className="text-sm font-medium">
                      {t('wooAbandonedTitle')}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t('wooAbandonedInstructions')}
                    </p>
                    {wooAbandonedWebhookUrl ? (
                      <div className="space-y-1">
                        <Label htmlFor="woo-abandoned-webhook-url">
                          {t('wooAbandonedWebhookUrl')}
                        </Label>
                        <div className="flex gap-2">
                          <Input
                            id="woo-abandoned-webhook-url"
                            readOnly
                            value={wooAbandonedWebhookUrl}
                          />
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() =>
                              void copyWooValue(wooAbandonedWebhookUrl)
                            }
                          >
                            <Copy className="size-4" />
                          </Button>
                        </div>
                      </div>
                    ) : null}
                    <div className="space-y-2">
                      <Label htmlFor="woo-abandoned-template">
                        {t('wooAbandonedTemplateLabel')}
                      </Label>
                      <Input
                        id="woo-abandoned-template"
                        placeholder="abandoned_cart"
                        value={wooAbandonedTemplateName}
                        onChange={(e) =>
                          setWooAbandonedTemplateName(e.target.value)
                        }
                      />
                      <p className="text-xs text-muted-foreground">
                        {t.raw('wooAbandonedTemplateHint')}
                      </p>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="woo-abandoned-language">
                        {t('wooAbandonedLanguageLabel')}
                      </Label>
                      <Input
                        id="woo-abandoned-language"
                        value={wooAbandonedTemplateLanguage}
                        onChange={(e) =>
                          setWooAbandonedTemplateLanguage(e.target.value)
                        }
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      onClick={() => void handleSaveWooSettings()}
                      disabled={wooSaving}
                    >
                      {wooSaving ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : null}
                      {wooSaving ? t('wooSaving') : t('wooSave')}
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => void handleDisconnectWoo()}
                      disabled={wooDisconnecting}
                      className="border-red-500/40 bg-red-500/10 text-red-700 hover:border-red-500/60 hover:bg-red-500/20 hover:text-red-700"
                    >
                      {wooDisconnecting ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Trash2 className="size-4" />
                      )}
                      {wooDisconnecting
                        ? t('wooDisconnecting')
                        : t('wooDisconnect')}
                    </Button>
                  </div>
                  <p className="text-muted-foreground text-xs">{t('wooTemplateSaveWebhookHint')}</p>
                </div>
              </RequireRole>
            </div>
          ) : (
            <RequireRole min="admin">
              <div className="space-y-3">
                <div className="space-y-2 rounded-md border p-3">
                  <Label htmlFor="woo-webhook-url-before-connect">
                    {t('wooDeliveryUrl')}
                  </Label>
                  <div className="flex gap-2">
                    <Input
                      id="woo-webhook-url-before-connect"
                      readOnly
                      value={wooWebhookUrl}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void copyWooValue(wooWebhookUrl)}
                    >
                      <Copy className="size-4" />
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t('wooPreConnectUrlHint')}
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="woo-store">{t('wooStoreLabel')}</Label>
                  <Input
                    id="woo-store"
                    placeholder={t('wooStorePlaceholder')}
                    value={wooStoreUrl}
                    onChange={(e) => setWooStoreUrl(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="woo-key">{t('wooKeyLabel')}</Label>
                  <Input
                    id="woo-key"
                    placeholder={t('wooKeyPlaceholder')}
                    value={wooConsumerKey}
                    onChange={(e) => setWooConsumerKey(e.target.value)}
                    autoComplete="off"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="woo-secret">{t('wooSecretLabel')}</Label>
                  <Input
                    id="woo-secret"
                    type="password"
                    placeholder={t('wooSecretPlaceholder')}
                    value={wooConsumerSecret}
                    onChange={(e) => setWooConsumerSecret(e.target.value)}
                    autoComplete="off"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="woo-webhook-secret-before-connect">
                    {t('wooWebhookSecret')}
                  </Label>
                  <Input
                    id="woo-webhook-secret-before-connect"
                    type="password"
                    placeholder={t('wooWebhookSecretPlaceholder')}
                    value={wooWebhookSecret}
                    onChange={(e) => setWooWebhookSecret(e.target.value)}
                    autoComplete="off"
                  />
                  <p className="text-xs text-muted-foreground">
                    {t('wooWebhookSecretHint')}
                  </p>
                </div>
                <p className="text-xs text-muted-foreground">
                  {t('wooConnectFieldsHint')}
                </p>
                <Button
                  onClick={() => void handleConnectWoo()}
                  disabled={wooConnecting || !canEditSettings}
                >
                  {wooConnecting ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : null}
                  {wooConnecting ? t('wooConnecting') : t('wooConnect')}
                </Button>
              </div>
            </RequireRole>
          )}
        </CardContent>
      </Card>
      ) : null}
      </div>

      <div className="space-y-4">
        <SettingsPanelHead
          title={t('webhooksTitle')}
          description={t.rich('webhooksDesc', {
            headerCode: (chunks: ReactNode) => (
              <code className="text-xs">{chunks}</code>
            ),
          })}
          action={
            <RequireRole min="admin">
              <Button onClick={() => setCreateOpen(true)}>
                <Plus className="size-4" />
                {t('newWebhook')}
              </Button>
            </RequireRole>
          }
        />

        {webhooks.length === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-10 text-center">
              <Webhook className="text-muted-foreground size-6" />
              <p className="text-muted-foreground mt-2 text-sm">
                {t('noWebhooks')}
              </p>
              {canEditSettings ? (
                <p className="text-muted-foreground mt-1 text-xs">
                  {t('createWebhookHint')}
                </p>
              ) : (
                <p className="text-muted-foreground mt-1 text-xs">
                  {t('askAdminHint')}
                </p>
              )}
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-0">
              <ul className="divide-border divide-y">
                {webhooks.map((w) => (
                  <li
                    key={w.id}
                    className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:gap-4"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`truncate text-sm font-medium ${
                            w.is_active
                              ? 'text-foreground'
                              : 'text-muted-foreground'
                          }`}
                        >
                          {w.url}
                        </span>
                        {!w.is_active && (
                          <Badge
                            className="border-border bg-muted text-muted-foreground text-[10px] tracking-wide uppercase"
                          >
                            {t('disabled')}
                          </Badge>
                        )}
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {w.events.map((ev) => (
                          <Badge
                            key={ev}
                            className="border-border bg-muted text-muted-foreground text-[10px]"
                          >
                            {ev}
                          </Badge>
                        ))}
                      </div>
                      <p className="text-muted-foreground mt-1.5 text-xs">
                        {t('created', { date: fmtDate(w.created_at) })}
                        {w.last_delivery_at
                          ? ` · ${t('lastDelivery', {
                              date: fmtDate(w.last_delivery_at),
                            })}`
                          : ''}
                        {w.failure_count > 0
                          ? ` · ${t('failures', { count: w.failure_count })}`
                          : ''}
                      </p>
                    </div>

                    <RequireRole min="admin">
                      <div className="flex items-center gap-2 self-start sm:self-auto">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setEditing(w)}
                        >
                          <Pencil className="size-4" />
                          {t('edit')}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void handleToggle(w)}
                        >
                          {w.is_active ? t('disable') : t('enable')}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void handleDelete(w)}
                          disabled={deleting === w.id}
                          className="border-red-500/40 bg-red-500/10 text-red-700 hover:border-red-500/60 hover:bg-red-500/20 hover:text-red-700"
                        >
                          {deleting === w.id ? (
                            <Loader2 className="size-4 animate-spin" />
                          ) : (
                            <Trash2 className="size-4" />
                          )}
                          {t('delete')}
                        </Button>
                      </div>
                    </RequireRole>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
      </div>

      <CreateWebhookDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={load}
      />
      <EditWebhookDialog
        endpoint={editing}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        onSaved={(updated) => {
          setWebhooks((prev) =>
            prev.map((w) => (w.id === updated.id ? updated : w)),
          );
          setEditing(null);
        }}
      />
    </section>
  );
}

function WebhookEventCheckboxes({
  events,
  onToggle,
}: {
  events: WebhookEvent[];
  onToggle: (event: WebhookEvent, checked: boolean) => void;
}) {
  return (
    <div className="space-y-2">
      {WEBHOOK_EVENTS.map((event) => (
        <label key={event} className="flex items-start gap-2 text-sm">
          <Checkbox
            checked={events.includes(event)}
            onCheckedChange={(c) => onToggle(event, c === true)}
          />
          <span>
            <span className="font-mono text-xs text-foreground">{event}</span>
            <span className="text-muted-foreground block text-xs">
              {WEBHOOK_EVENT_DESCRIPTIONS[event]}
            </span>
          </span>
        </label>
      ))}
    </div>
  );
}

function EditWebhookDialog({
  endpoint,
  onOpenChange,
  onSaved,
}: {
  endpoint: ApiWebhookEndpoint | null;
  onOpenChange: (open: boolean) => void;
  onSaved: (webhook: ApiWebhookEndpoint) => void;
}) {
  const t = useTranslations('Settings.integrations');
  const [url, setUrl] = useState('');
  const [events, setEvents] = useState<WebhookEvent[]>([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!endpoint) return;
    setUrl(endpoint.url);
    setEvents(
      endpoint.events.filter((e): e is WebhookEvent =>
        (WEBHOOK_EVENTS as readonly string[]).includes(e),
      ),
    );
    setSubmitting(false);
  }, [endpoint]);

  function toggleEvent(event: WebhookEvent, checked: boolean) {
    setEvents((prev) =>
      checked ? [...prev, event] : prev.filter((e) => e !== event),
    );
  }

  async function handleSave() {
    if (!endpoint) return;
    const trimmed = url.trim();
    if (!trimmed) {
      toast.error(t('urlRequired'));
      return;
    }
    if (events.length === 0) {
      toast.error(t('eventsRequired'));
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`/api/account/webhooks/${endpoint.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed, events }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(
          (data as { error?: string }).error || t('updateFailed'),
        );
        return;
      }
      toast.success(t('updateSuccess'));
      onSaved((data as { webhook: ApiWebhookEndpoint }).webhook);
    } catch (err) {
      console.error('[EditWebhookDialog]', err);
      toast.error(t('networkError'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={!!endpoint} onOpenChange={onOpenChange}>
      <DialogContent className="border-border bg-card sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('editWebhookTitle')}</DialogTitle>
          <DialogDescription>{t('editWebhookDesc')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="edit-webhook-url">{t('urlLabel')}</Label>
            <Input
              id="edit-webhook-url"
              placeholder="https://hooks.zapier.com/..."
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label>{t('eventsLabel')}</Label>
            <WebhookEventCheckboxes events={events} onToggle={toggleEvent} />
          </div>
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          >
            {t('cancel')}
          </Button>
          <Button onClick={() => void handleSave()} disabled={submitting}>
            {submitting ? <Loader2 className="size-4 animate-spin" /> : null}
            {submitting ? t('saving') : t('saveWebhook')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CreateWebhookDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}) {
  const t = useTranslations('Settings.integrations');
  const [url, setUrl] = useState('');
  const [events, setEvents] = useState<WebhookEvent[]>([
    'message.received',
    'message.sent',
    'contact.created',
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);

  function reset() {
    setUrl('');
    setEvents(['message.received', 'message.sent', 'contact.created']);
    setSubmitting(false);
    setCreatedSecret(null);
  }

  function toggleEvent(event: WebhookEvent, checked: boolean) {
    setEvents((prev) =>
      checked ? [...prev, event] : prev.filter((e) => e !== event),
    );
  }

  async function handleCreate() {
    const trimmed = url.trim();
    if (!trimmed) {
      toast.error(t('urlRequired'));
      return;
    }
    if (events.length === 0) {
      toast.error(t('eventsRequired'));
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/account/webhooks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed, events }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || t('createFailed'));
        return;
      }
      setCreatedSecret(data.secret as string);
      onCreated();
    } catch (err) {
      console.error('[CreateWebhookDialog]', err);
      toast.error(t('networkError'));
    } finally {
      setSubmitting(false);
    }
  }

  async function copySecret() {
    if (!createdSecret) return;
    try {
      await navigator.clipboard.writeText(createdSecret);
      toast.success(t('copySuccess'));
    } catch {
      toast.error(t('copyFailed'));
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        onOpenChange(v);
        if (!v) reset();
      }}
    >
      <DialogContent className="border-border bg-card sm:max-w-md">
        {createdSecret ? (
          <>
            <DialogHeader>
              <DialogTitle>{t('secretTitle')}</DialogTitle>
              <DialogDescription>{t('secretDesc')}</DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label>{t('signingSecret')}</Label>
              <div className="flex gap-2">
                <Input
                  readOnly
                  value={createdSecret}
                  className="font-mono text-xs"
                />
                <Button variant="outline" size="icon" onClick={() => void copySecret()}>
                  <Copy className="size-4" />
                </Button>
              </div>
            </div>
            <DialogFooter>
              <Button onClick={() => onOpenChange(false)}>{t('done')}</Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t('newWebhookTitle')}</DialogTitle>
              <DialogDescription>{t('newWebhookDesc')}</DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="webhook-url">{t('urlLabel')}</Label>
                <Input
                  id="webhook-url"
                  placeholder="https://hooks.zapier.com/..."
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>{t('eventsLabel')}</Label>
                <WebhookEventCheckboxes events={events} onToggle={toggleEvent} />
              </div>
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={submitting}
              >
                {t('cancel')}
              </Button>
              <Button onClick={() => void handleCreate()} disabled={submitting}>
                {submitting ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : null}
                {submitting ? t('creating') : t('createWebhook')}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
