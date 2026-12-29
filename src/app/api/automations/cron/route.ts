import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { resumePendingExecution } from '@/lib/automations/engine'
import type { AutomationContext } from '@/lib/automations/engine'
import { drainBroadcasts } from '@/lib/broadcasts/drain'
import { processDueAbandonedCheckouts } from '@/lib/shopify/abandoned'
import { processDueWooAbandonedCarts } from '@/lib/woocommerce/abandoned'
import { processDueDeliveryFollowups } from '@/lib/commerce/delivery-thank-you'

export const maxDuration = 300

/**
 * Drain due `automation_pending_executions` rows. Meant to be hit
 * on a schedule (Vercel Cron / external pinger) — requires a shared
 * secret via the `x-cron-secret` header to match
 * `AUTOMATION_CRON_SECRET`.
 *
 * Also drains due Shopify + WooCommerce abandoned-cart WhatsApp
 * reminders and large/windowed broadcasts so operators don't need
 * separate /api/shopify/cron or /api/broadcasts/cron jobs.
 *
 * The claim step (status = 'running') serves as a simple lock so
 * overlapping invocations don't double-process rows. Best-effort
 * only; expensive SELECT ... FOR UPDATE is avoided in favor of a
 * two-step UPDATE-by-id.
 */
export async function GET(request: Request) {
  const expected = process.env.AUTOMATION_CRON_SECRET
  if (!expected) {
    return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  }
  const supplied = request.headers.get('x-cron-secret') ?? ''
  const suppliedBuf = Buffer.from(supplied)
  const expectedBuf = Buffer.from(expected)
  if (
    suppliedBuf.length !== expectedBuf.length ||
    !timingSafeEqual(suppliedBuf, expectedBuf)
  ) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const admin = supabaseAdmin()
  const { data: due, error } = await admin
    .from('automation_pending_executions')
    .select('*')
    .eq('status', 'pending')
    .lte('run_at', new Date().toISOString())
    .order('run_at', { ascending: true })
    .limit(50)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  let processed = 0
  for (const row of due ?? []) {
    const { data: claim } = await admin
      .from('automation_pending_executions')
      .update({ status: 'running' })
      .eq('id', row.id)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle()
    if (!claim) continue

    await resumePendingExecution({
      id: row.id as string,
      automation_id: row.automation_id as string,
      // account_id is NOT NULL on automation_pending_executions
      // post-017; the engine uses it for tenant-scoped lookups.
      account_id: row.account_id as string,
      user_id: row.user_id as string,
      contact_id: (row.contact_id as string | null) ?? null,
      log_id: (row.log_id as string | null) ?? null,
      parent_step_id: (row.parent_step_id as string | null) ?? null,
      branch: (row.branch as 'yes' | 'no' | null) ?? null,
      next_step_position: row.next_step_position as number,
      context: (row.context as AutomationContext) ?? {},
    })
    processed++
  }

  let abandoned = { processed: 0, sent: 0, skipped: 0 }
  try {
    abandoned = await processDueAbandonedCheckouts(admin, 25)
  } catch (err) {
    console.error('[automations/cron] abandoned checkouts:', err)
  }

  let wooAbandoned = { processed: 0, sent: 0, skipped: 0 }
  try {
    wooAbandoned = await processDueWooAbandonedCarts(admin, 25)
  } catch (err) {
    console.error('[automations/cron] woo abandoned carts:', err)
  }

  let broadcasts: Awaited<ReturnType<typeof drainBroadcasts>> | {
    processed: number
    reclaimed: number
    claimsReleased: number
    pausedOutsideWindow: number
    snapshot: Record<string, number>
    errors: string[]
  } = {
    processed: 0,
    reclaimed: 0,
    claimsReleased: 0,
    pausedOutsideWindow: 0,
    snapshot: {},
    errors: [],
  }
  let deliveryThankYou = { processed: 0, sent: 0, skipped: 0 }
  try {
    deliveryThankYou = await processDueDeliveryFollowups(admin, 25)
  } catch (err) {
    console.error('[automations/cron] delivery thank-you:', err)
  }
  try {
    broadcasts = await drainBroadcasts(admin)
  } catch (err) {
    console.error('[automations/cron] broadcasts:', err)
    broadcasts = {
      ...broadcasts,
      errors: [err instanceof Error ? err.message : String(err)],
    }
  }

  return NextResponse.json({
    processed,
    abandoned,
    wooAbandoned,
    deliveryThankYou,
    broadcasts,
  })
}
