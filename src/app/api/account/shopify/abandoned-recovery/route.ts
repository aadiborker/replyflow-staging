import { NextResponse } from 'next/server';
import { requireRole, toErrorResponse } from '@/lib/auth/account';

export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent');
    const range = Number(new URL(request.url).searchParams.get('days'));
    const days = [7, 30, 90].includes(range) ? range : 30;
    const since = new Date(Date.now() - days * 86400000).toISOString();
    const table = 'shopify_abandoned_checkouts';
    const [summary, paid, sent] = await Promise.all([
      supabase.rpc('shopify_recovery_summary', {
        p_account: accountId,
        p_since: since,
      }),
      supabase
        .from(table)
        .select(
          'id,phone,email,customer_name,recovered_at,recovered_total,currency:order_currency,products:order_products'
        )
        .eq('account_id', accountId)
        .eq('status', 'recovered')
        .gte('recovered_at', since)
        .order('recovered_at', { ascending: false })
        .limit(50),
      supabase
        .from(table)
        .select(
          'id,phone,email,customer_name,sent_at,cart_total,currency,products'
        )
        .eq('account_id', accountId)
        .gte('sent_at', since)
        .order('sent_at', { ascending: false })
        .limit(50),
    ]);
    const error = summary.error ?? paid.error ?? sent.error;
    if (error) throw error;
    return NextResponse.json({
      totals: summary.data,
      recent: paid.data,
      recent_sent: sent.data,
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
