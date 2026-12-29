'use client';

import dynamic from 'next/dynamic';
import { useEffect, Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useAuth } from '@/hooks/use-auth';
import { canEditSettings } from '@/lib/auth/roles';
import { hasModule } from '@/lib/account-modules';
import { ModuleGate } from '@/components/account/module-gate';
import { MessageVolumeCard } from '@/components/reports/message-volume-card';
import { MessageCostCard } from '@/components/reports/message-cost-card';
import { CommerceChannelReport } from '@/components/reports/commerce-channel-report';
import { TemplateMessagesCard } from '@/components/reports/template-messages-card';
import { ReportsOverview } from '@/components/reports/reports-overview';

const StoreReport = dynamic(() =>
  import('@/components/reports/store-report').then((m) => m.StoreReport)
);

const BroadcastReport = dynamic(() =>
  import('@/components/reports/broadcast-report').then((m) => m.BroadcastReport)
);

export default function ReportsPage() {
  return (
    <Suspense fallback={null}>
      <ReportsContent />
    </Suspense>
  );
}

function ReportsContent() {
  const t = useTranslations('Reports');
  const router = useRouter();
  const tab = useSearchParams().get('tab');
  const { account, accountRole, profileLoading } = useAuth();
  const [connections, setConnections] = useState<{
    woocommerce: boolean;
    shopify: boolean;
  }>({ woocommerce: false, shopify: false });
  const [connectionsReady, setConnectionsReady] = useState(false);

  useEffect(() => {
    if (!account?.id || !hasModule(account.enabled_modules, 'commerce')) return;
    const controller = new AbortController();
    void Promise.all(
      ['woocommerce', 'shopify'].map(async (platform) => {
        const response = await fetch('/api/account/' + platform, {
          signal: controller.signal,
          cache: 'no-store',
        });
        if (!response.ok) throw new Error('Connection status unavailable');
        return Boolean((await response.json()).connection);
      })
    )
      .then(([woocommerce, shopify]) => {
        if (!controller.signal.aborted) {
          setConnections({ woocommerce, shopify });
          setConnectionsReady(true);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setConnectionsReady(false);
      });
    return () => controller.abort();
  }, [account?.id, account?.enabled_modules]);

  useEffect(() => {
    if (profileLoading) return;
    if (!accountRole || !canEditSettings(accountRole)) {
      router.replace('/dashboard');
    }
  }, [accountRole, profileLoading, router]);

  if (profileLoading || !accountRole || !canEditSettings(accountRole)) {
    return (
      <div className="text-muted-foreground p-6 text-sm">{t('loading')}</div>
    );
  }

  const modules = account?.enabled_modules;
  const showUsage = hasModule(modules, 'reports_usage');
  const canReport = showUsage && hasModule(modules, 'broadcasts');
  const showCommerce = hasModule(modules, 'commerce');

  const tabs = [
    ['overview', 'Overview'],
    ...(canReport ? [['broadcasts', 'Broadcasts']] : []),
    ...(showCommerce && connectionsReady && connections.woocommerce
      ? [['woocommerce', 'WooCommerce']]
      : []),
    ...(showCommerce && connectionsReady && connections.shopify
      ? [['shopify', 'Shopify']]
      : []),
  ];
  const active = tabs.find(([id]) => id === tab)?.[0] ?? 'overview';
  return (
    <ModuleGate anyReports>
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-6">
        <div>
          <h1 className="text-foreground text-2xl font-semibold tracking-tight">
            {t('title')}
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">{t('subtitle')}</p>
        </div>

        {tabs.length > 1 && (
          <nav
            aria-label="Report categories"
            className="bg-muted flex w-fit max-w-full flex-wrap gap-1 rounded-lg p-1"
          >
            {tabs.map(([id, label]) => (
              <button
                type="button"
                key={id}
                aria-pressed={active === id}
                onClick={() =>
                  router.replace(
                    id === 'overview' ? '/reports' : '/reports?tab=' + id,
                    { scroll: false }
                  )
                }
                className="text-muted-foreground aria-pressed:bg-card aria-pressed:text-foreground rounded-md px-3 py-2 text-sm font-medium aria-pressed:shadow-sm"
              >
                {label}
              </button>
            ))}
          </nav>
        )}
        {active === 'woocommerce' || active === 'shopify' ? (
          <StoreReport key={account?.id + active} platform={active} />
        ) : active === 'broadcasts' ? (
          <BroadcastReport key={account?.id} />
        ) : (
          <ReportsOverview showUsage={showUsage} showCommerce={showCommerce}>
            {showUsage ? <TemplateMessagesCard /> : null}
            {showCommerce ? <CommerceChannelReport /> : null}
            {showUsage ? (
              <div className="grid items-start gap-4 md:grid-cols-2">
                <MessageCostCard />
                <MessageVolumeCard />
              </div>
            ) : null}
          </ReportsOverview>
        )}
      </div>
    </ModuleGate>
  );
}
