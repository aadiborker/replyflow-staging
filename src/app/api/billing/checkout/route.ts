import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { billingAdmin } from '@/lib/billing/server'
import { ADDONS, PLANS, type Addon, type Plan } from '@/lib/billing/catalog'
import { entitlementsAt } from '@/lib/billing/entitlements'
import { razorpayApi, testKeys, verifiedPlan, type Purchase } from '@/lib/billing/razorpay'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'

export async function POST(request: Request) {
  try {
    const { accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`billing:checkout:${userId}`, RATE_LIMITS.adminAction)
    if (!limit.success) return rateLimitResponse(limit)
    const body = await request.json().catch(() => null)
    const purchase: Purchase | null = body?.type === 'plan' && typeof body.code === 'string' && Object.hasOwn(PLANS, body.code)
      ? { type: 'plan', code: body.code as Plan }
      : body?.type === 'addon' && typeof body.code === 'string' && Object.hasOwn(ADDONS, body.code)
        ? { type: 'addon', code: body.code as Addon }
        : null
    if (!purchase) return NextResponse.json({ error: 'Choose a monthly plan or add-on' }, { status: 400 })
    const { id: keyId } = testKeys()
    const db = billingAdmin()
    const [baseResult, addonsResult] = await Promise.all([
      db.from('account_subscriptions').select('plan,status,paid_until,cancel_at_period_end,razorpay_subscription_id').eq('account_id', accountId).maybeSingle(),
      db.from('account_addons').select('addon,quantity,paid_until,cancel_at_period_end,razorpay_subscription_id').eq('account_id', accountId),
    ])
    if (baseResult.error || addonsResult.error) throw baseResult.error ?? addonsResult.error
    const base = baseResult.data
    const addons = addonsResult.data ?? []
    const access = entitlementsAt(base, addons)
    if (purchase.type === 'plan' && access.active) return NextResponse.json({ error: 'A paid plan is already active' }, { status: 409 })
    if (purchase.type === 'plan' && base?.razorpay_subscription_id && !base.cancel_at_period_end && base.status !== 'cancelled') {
      return NextResponse.json({ error: 'Resolve or cancel the existing Razorpay subscription before buying another plan' }, { status: 409 })
    }
    if (purchase.type === 'addon') {
      if (!access.active || !(ADDONS[purchase.code].eligiblePlans as readonly string[]).includes(base!.plan)) {
        return NextResponse.json({ error: 'This add-on requires an eligible paid plan' }, { status: 409 })
      }
      if (addons.some(row => row.addon === purchase.code && new Date(row.paid_until).getTime() > Date.now())) {
        return NextResponse.json({ error: 'This add-on is already paid' }, { status: 409 })
      }
      if (addons.some(row => row.addon === purchase.code && row.razorpay_subscription_id && !row.cancel_at_period_end)) {
        return NextResponse.json({ error: 'Resolve or cancel the existing add-on renewal before buying again' }, { status: 409 })
      }
    }
    let pendingQuery = db.from('billing_checkout_intents')
      .select('id,item_code,state,created_at,razorpay_subscription_id').eq('account_id', accountId)
      .eq('item_type', purchase.type)
    if (purchase.type === 'addon') pendingQuery = pendingQuery.eq('item_code', purchase.code)
    const { data: existing, error: pendingError } = await pendingQuery.in('state', ['pending', 'ready']).maybeSingle()
    if (pendingError) throw pendingError
    if (existing && existing.item_code !== purchase.code) {
      return NextResponse.json({ error: 'Finish or cancel the other plan checkout first' }, { status: 409 })
    }
    if (existing?.state === 'ready' && existing.razorpay_subscription_id) {
      const current = await razorpayApi<{ status: string }>(`/subscriptions/${existing.razorpay_subscription_id}`)
      if (current.status === 'created') {
        return NextResponse.json({ keyId, subscriptionId: existing.razorpay_subscription_id })
      }
      if (!['expired', 'cancelled', 'completed'].includes(current.status)) {
        return NextResponse.json({ error: 'Payment is processing. Check billing status shortly.' }, { status: 409 })
      }
    }
    if (existing?.state === 'pending' && Date.now() - new Date(existing.created_at).getTime() < 15 * 60_000) {
      return NextResponse.json({ error: 'Checkout is being prepared. Retry shortly.' }, { status: 409 })
    }
    if (existing) {
      const { error } = await db.from('billing_checkout_intents').update({ state: 'failed' }).eq('id', existing.id)
      if (error) throw error
    }
    const razorpayPlanId = await verifiedPlan(purchase)
    const { data: intent, error: insertError } = await db.from('billing_checkout_intents').insert({
      account_id: accountId, item_type: purchase.type, item_code: purchase.code,
      razorpay_plan_id: razorpayPlanId,
    }).select('id').single()
    if (insertError || !intent) throw insertError ?? new Error('Could not prepare checkout')
    try {
      // shortcut: 120 monthly cycles; choose a replacement policy before the tenth year.
      const subscription = await razorpayApi<{ id: string }>('/subscriptions', 'POST', {
        plan_id: razorpayPlanId, total_count: 120, quantity: 1, customer_notify: true,
        notes: { replyflow_intent_id: intent.id },
      })
      if (!subscription.id?.startsWith('sub_')) throw new Error('Razorpay returned no subscription ID')
      const { error } = await db.from('billing_checkout_intents')
        .update({ state: 'ready', razorpay_subscription_id: subscription.id }).eq('id', intent.id)
      if (error) throw error
      return NextResponse.json({ keyId, subscriptionId: subscription.id })
    } catch (error) {
      await db.from('billing_checkout_intents').update({ state: 'failed' }).eq('id', intent.id)
      throw error
    }
  } catch (error) {
    if (error instanceof Error && /Razorpay Test Mode|Missing test plan/.test(error.message)) {
      return NextResponse.json({ error: error.message }, { status: 503 })
    }
    return toErrorResponse(error)
  }
}
