import { NextResponse } from 'next/server';

import {
  getCurrentAccount,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account';
import { createClient } from '@/lib/supabase/server';

/**
 * GET /api/account/woocommerce/abandoned-recovery
 * Account-scoped abandoned-cart recovery totals + recent recovered rows.
 * Query: ?days=7|30|90 (default 30)
 */
export async function GET(request: Request) {
  try {
    await requireRole('agent');
  } catch (err) {
    return toErrorResponse(err);
  }

  let accountId: string;
  try {
    const ctx = await getCurrentAccount();
    accountId = ctx.accountId;
  } catch (err) {
    return toErrorResponse(err);
  }

  const url = new URL(request.url);
  const daysRaw = Number(url.searchParams.get('days') ?? '30');
  const days = [7, 30, 90].includes(daysRaw) ? daysRaw : 30;
  const since = new Date(
    Date.now() - days * 24 * 60 * 60 * 1000,
  ).toISOString();

  const supabase = await createClient();

  const [
    recoveredRes,
    recoveredRowsRes,
    sentRes,
    sentRowsRes,
    pendingRes,
    completeOrderClicksRes,
  ] = await Promise.all([
    supabase
      .from('woocommerce_abandoned_carts')
      .select('id, recovered_total', { count: 'exact' })
      .eq('account_id', accountId)
      .eq('status', 'recovered')
      .gte('recovered_at', since),
    supabase
      .from('woocommerce_abandoned_carts')
      .select(
        'id, phone, email, customer_name, recovered_total, recovered_product_names, product_names, cart_total, recovered_at, external_cart_id',
      )
      .eq('account_id', accountId)
      .eq('status', 'recovered')
      .gte('recovered_at', since)
      .order('recovered_at', { ascending: false })
      .limit(50),
    supabase
      .from('woocommerce_abandoned_carts')
      .select('id', { count: 'exact', head: true })
      .eq('account_id', accountId)
      .eq('status', 'sent')
      .gte('sent_at', since),
    supabase
      .from('woocommerce_abandoned_carts')
      .select(
        'id, phone, email, customer_name, product_names, cart_total, sent_at, external_cart_id',
      )
      .eq('account_id', accountId)
      .eq('status', 'sent')
      .gte('sent_at', since)
      .order('sent_at', { ascending: false })
      .limit(50),
    supabase
      .from('woocommerce_abandoned_carts')
      .select('id', { count: 'exact', head: true })
      .eq('account_id', accountId)
      .eq('status', 'pending'),
    // "Complete Order" taps — only counted when the Meta URL button uses
    // ReplyFlow /l/{code} short links (source_kind = abandoned_cart).
    supabase
      .from('tracked_outbound_link_clicks')
      .select('id, link:tracked_outbound_links!inner(source_kind)')
      .eq('account_id', accountId)
      .gte('clicked_at', since)
      .limit(10000),
  ]);

  if (recoveredRes.error) {
    return NextResponse.json(
      { error: recoveredRes.error.message },
      { status: 500 },
    );
  }
  if (recoveredRowsRes.error) {
    return NextResponse.json(
      { error: recoveredRowsRes.error.message },
      { status: 500 },
    );
  }
  if (sentRowsRes.error) {
    return NextResponse.json(
      { error: sentRowsRes.error.message },
      { status: 500 },
    );
  }

  const recoveredRows = recoveredRes.data ?? [];
  const recoveredRevenue = recoveredRows.reduce((sum, row) => {
    const n = Number(row.recovered_total);
    return sum + (Number.isFinite(n) ? n : 0);
  }, 0);

  const completeOrderClicks = completeOrderClicksRes.error
    ? 0
    : (completeOrderClicksRes.data ?? []).filter((row) => {
        const link = row.link as { source_kind?: string } | null;
        return link?.source_kind === 'abandoned_cart';
      }).length;

  return NextResponse.json({
    days,
    since,
    totals: {
      recovered_count: recoveredRes.count ?? recoveredRows.length,
      recovered_revenue: recoveredRevenue,
      reminders_sent: sentRes.count ?? 0,
      pending: pendingRes.count ?? 0,
      complete_order_clicks: completeOrderClicks,
    },
    recent: (recoveredRowsRes.data ?? []).map((row) => ({
      id: row.id,
      phone: row.phone,
      email: row.email,
      customer_name: row.customer_name,
      recovered_total: row.recovered_total,
      products:
        row.recovered_product_names || row.product_names || null,
      recovered_at: row.recovered_at,
      external_cart_id: row.external_cart_id,
    })),
    recent_sent: (sentRowsRes.data ?? []).map((row) => ({
      id: row.id,
      phone: row.phone,
      email: row.email,
      customer_name: row.customer_name,
      cart_total: row.cart_total,
      products: row.product_names || null,
      sent_at: row.sent_at,
      external_cart_id: row.external_cart_id,
    })),
  });
}
