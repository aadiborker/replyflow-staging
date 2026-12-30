import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { billingAdmin } from '@/lib/billing/server'
import { ADDONS, PLANS, type Addon, type Plan } from '@/lib/billing/catalog'
import { entitlementsAt } from '@/lib/billing/entitlements'
import { price, upgradePrice, razorpayApi, testKeys, type Purchase } from '@/lib/billing/razorpay'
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
      db.from('account_subscriptions').select('plan,status,paid_until').eq('account_id', accountId).maybeSingle(),
      db.from('account_addons').select('addon,quantity,paid_until').eq('account_id', accountId),
    ])
    if (baseResult.error || addonsResult.error) throw baseResult.error ?? addonsResult.error
    const base = baseResult.data
    const addons = addonsResult.data ?? []
    const access = entitlementsAt(base, addons)
    const renewalWindow = Date.now() + 7 * 86400_000
    const upgrading = purchase.type === 'plan' && access.active && base?.plan !== purchase.code
    if (purchase.type === 'plan') {
      if (upgrading && price(purchase) <= PLANS[base!.plan as Plan].monthlyPaise) return NextResponse.json({ error: 'Choose a higher plan to upgrade' }, { status: 409 })
      if (upgrading && (body?.quote?.fromPlan !== base!.plan || body?.quote?.paidUntil !== base!.paid_until || body?.quote?.amount !== upgradePrice(base!.plan, purchase.code, base!.paid_until!))) {
        return NextResponse.json({ error: 'Upgrade price changed. Select the plan again to see the latest amount.' }, { status: 409 })
      }
      if (access.active && !upgrading && new Date(base!.paid_until!).getTime() > renewalWindow) return NextResponse.json({ error: 'Renewal opens seven days before expiry' }, { status: 409 })
    } else {
      if (!access.active || !(ADDONS[purchase.code].eligiblePlans as readonly string[]).includes(base!.plan)) {
        return NextResponse.json({ error: 'This add-on requires an eligible paid plan' }, { status: 409 })
      }
      const current = addons.find(row => row.addon === purchase.code)
      if (current && new Date(current.paid_until).getTime() > renewalWindow) {
        return NextResponse.json({ error: 'Renewal opens seven days before expiry' }, { status: 409 })
      }
    }
    let pendingQuery = db.from('billing_checkout_intents')
      .select('id,item_code,state,created_at,razorpay_order_id,amount_paise,upgrade_from_plan,upgrade_paid_until').eq('account_id', accountId).eq('item_type', purchase.type)
    if (purchase.type === 'addon') pendingQuery = pendingQuery.eq('item_code', purchase.code)
    const { data: existing, error: pendingError } = await pendingQuery.in('state', ['pending', 'ready']).maybeSingle()
    if (pendingError) throw pendingError
    if (existing && existing.item_code !== purchase.code) return NextResponse.json({ error: 'Finish the other plan checkout first' }, { status: 409 })
    const staleUpgrade = !!existing?.upgrade_from_plan && (existing.upgrade_from_plan !== base?.plan || existing.upgrade_paid_until !== base?.paid_until || existing.amount_paise !== body?.quote?.amount || !access.active)
    if (existing?.state === 'ready' && existing.razorpay_order_id) {
      const order = await razorpayApi<{ status: string }>(`/orders/${existing.razorpay_order_id}`)
      if (order.status === 'paid') return NextResponse.json({ error: 'Payment is processing. Refresh billing shortly.' }, { status: 409 })
      if (!staleUpgrade) return NextResponse.json({ keyId, orderId: existing.razorpay_order_id, amount: existing.amount_paise })
    }
    if (existing?.state === 'pending' && !staleUpgrade && Date.now() - new Date(existing.created_at).getTime() < 15 * 60_000) {
      return NextResponse.json({ error: 'Checkout is being prepared. Retry shortly.' }, { status: 409 })
    }
    if (existing) {
      const { error } = await db.from('billing_checkout_intents').update({ state: 'failed' }).eq('id', existing.id)
      if (error) throw error
    }
    const amount = upgrading ? upgradePrice(base!.plan, purchase.code as Plan, base!.paid_until!) : price(purchase)
    const { data: intent, error: insertError } = await db.from('billing_checkout_intents').insert({
      account_id: accountId, item_type: purchase.type, item_code: purchase.code, amount_paise: amount,
      ...(upgrading ? { upgrade_from_plan: base!.plan, upgrade_paid_until: base!.paid_until } : {}),
    }).select('id').single()
    if (insertError || !intent) throw insertError ?? new Error('Could not prepare Checkout')
    try {
      const order = await razorpayApi<{ id: string }>('/orders', 'POST', {
        amount, currency: 'INR', receipt: intent.id, notes: { replyflow_intent_id: intent.id },
      })
      if (!order.id?.startsWith('order_')) throw new Error('Razorpay returned no order ID')
      const { error } = await db.from('billing_checkout_intents')
        .update({ state: 'ready', razorpay_order_id: order.id }).eq('id', intent.id)
      if (error) throw error
      return NextResponse.json({ keyId, orderId: order.id, amount })
    } catch (error) {
      await db.from('billing_checkout_intents').update({ state: 'failed' }).eq('id', intent.id)
      throw error
    }
  } catch (error) {
    if (error instanceof Error && /Razorpay Test Mode/.test(error.message)) {
      return NextResponse.json({ error: error.message }, { status: 503 })
    }
    return toErrorResponse(error)
  }
}
