import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { buildCommerceChannelReport } from '@/lib/reports/commerce-channels';
import { buildUtmConversionReport } from '@/lib/reports/utm-conversions';
import { createClient } from '@/lib/supabase/server';

/**
 * GET /api/reports/utm-conversions?from=YYYY-MM-DD&to=YYYY-MM-DD
 * WhatsApp commerce: channel summaries + product details, plus legacy campaigns.
 */
export async function GET(request: Request) {
  try {
    await requireRole('admin');
  } catch (err) {
    return toErrorResponse(err);
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('account_id')
    .eq('user_id', user.id)
    .maybeSingle();
  const accountId = profile?.account_id as string | undefined;
  if (!accountId) {
    return NextResponse.json({ error: 'No account' }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const fromParam = searchParams.get('from')?.trim() || '';
  const toParam = searchParams.get('to')?.trim() || '';

  const now = new Date();
  const defaultTo = now.toISOString().slice(0, 10);
  const defaultFromDate = new Date(now);
  defaultFromDate.setUTCDate(defaultFromDate.getUTCDate() - 29);
  const defaultFrom = defaultFromDate.toISOString().slice(0, 10);

  const fromDay = /^\d{4}-\d{2}-\d{2}$/.test(fromParam) ? fromParam : defaultFrom;
  const toDay = /^\d{4}-\d{2}-\d{2}$/.test(toParam) ? toParam : defaultTo;

  const fromIso = `${fromDay}T00:00:00.000Z`;
  const toIso = `${toDay}T23:59:59.999Z`;

  const [clicksRes, ordersRes, linksRes] = await Promise.all([
    supabase
      .from('tracked_outbound_link_clicks')
      .select(
        'id, link:tracked_outbound_links!inner(utm_campaign, utm_source, utm_content, label, source_kind)',
      )
      .eq('account_id', accountId)
      .gte('clicked_at', fromIso)
      .lte('clicked_at', toIso)
      .limit(10000),
    supabase
      .from('attributed_orders')
      .select(
        'utm_campaign, utm_source, utm_content, total_price, currency, ordered_at',
      )
      .eq('account_id', accountId)
      .gte('ordered_at', fromIso)
      .lte('ordered_at', toIso)
      .limit(5000),
    supabase
      .from('tracked_outbound_links')
      .select('utm_campaign, source_kind')
      .eq('account_id', accountId)
      .limit(2000),
  ]);

  if (clicksRes.error) {
    return NextResponse.json({ error: clicksRes.error.message }, { status: 500 });
  }
  if (ordersRes.error) {
    if (
      ordersRes.error.message.includes('attributed_orders') ||
      ordersRes.error.code === '42P01'
    ) {
      return NextResponse.json(
        {
          error:
            'Attributed orders table is missing. Apply migration 057_attributed_orders.sql.',
          code: 'migration_required',
        },
        { status: 503 },
      );
    }
    return NextResponse.json(
      { error: ordersRes.error.message },
      { status: 500 },
    );
  }

  type LinkEmbed = {
    utm_campaign: string | null;
    utm_source: string | null;
    utm_content: string | null;
    label: string | null;
    source_kind: string | null;
  };

  const clickRows = (clicksRes.data ?? []).map((row) => {
    const link = row.link as LinkEmbed | LinkEmbed[] | null;
    const meta = Array.isArray(link) ? link[0] : link;
    return {
      utm_campaign: meta?.utm_campaign ?? null,
      utm_source: meta?.utm_source ?? null,
      utm_content: meta?.utm_content ?? null,
      label: meta?.label ?? null,
      source_kind: meta?.source_kind ?? null,
      click_count: 1,
    };
  });

  const orders = ordersRes.data ?? [];

  const commerce = buildCommerceChannelReport(clickRows, orders);

  const ensureCampaigns = (linksRes.data ?? [])
    .map((row) => {
      if (typeof row.utm_campaign === 'string' && row.utm_campaign.trim()) {
        return row.utm_campaign.trim();
      }
      if (row.source_kind === 'abandoned_cart') return 'abandoned_cart';
      if (row.source_kind === 'payment_failed') return 'payment_failed';
      if (row.source_kind === 'flow_carousel') return 'shop';
      return null;
    })
    .filter((v): v is string => Boolean(v));

  // Legacy shape kept for any older clients / exports.
  const legacy = buildUtmConversionReport(
    clickRows.map((row) => ({
      utm_campaign: row.utm_campaign,
      utm_source: row.utm_source,
      source_kind: row.source_kind,
      click_count: row.click_count,
    })),
    orders,
    { ensureCampaigns },
  );

  return NextResponse.json({
    from: fromDay,
    to: toDay,
    total_clicks: commerce.total_clicks,
    total_orders: commerce.total_orders,
    total_revenue: commerce.total_revenue,
    currency: commerce.currency,
    channels: commerce.channels,
    details: commerce.details,
    campaigns: legacy.campaigns,
  });
}
