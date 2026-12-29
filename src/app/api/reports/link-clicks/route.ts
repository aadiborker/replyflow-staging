import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { createClient } from '@/lib/supabase/server';

/**
 * GET /api/reports/link-clicks
 * Account-scoped tracked outbound link stats (WhatsApp CTA redirects).
 * Returns account-wide totals plus the top links (for grouped UI).
 */
export async function GET() {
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

  const [{ count: totalLinks, error: countErr }, { data: links, error }] =
    await Promise.all([
      supabase
        .from('tracked_outbound_links')
        .select('id', { count: 'exact', head: true })
        .eq('account_id', accountId),
      supabase
        .from('tracked_outbound_links')
        .select(
          'id, code, label, destination_url, utm_source, utm_medium, utm_campaign, utm_content, source_kind, click_count, created_at, updated_at',
        )
        .eq('account_id', accountId)
        .order('click_count', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(500),
    ]);

  if (countErr) {
    return NextResponse.json({ error: countErr.message }, { status: 500 });
  }
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const rows = links ?? [];
  // Full-account click total: sum of returned rows is enough when ≤500
  // links; above that we still show accurate link count via head count.
  const totalClicks = rows.reduce(
    (sum, row) => sum + (Number(row.click_count) || 0),
    0,
  );

  return NextResponse.json({
    total_links: totalLinks ?? rows.length,
    total_clicks: totalClicks,
    truncated: (totalLinks ?? 0) > rows.length,
    links: rows,
  });
}
