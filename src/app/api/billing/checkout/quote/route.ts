import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { billingAdmin } from '@/lib/billing/server'
import { PLANS, type Plan } from '@/lib/billing/catalog'
import { entitlementsAt } from '@/lib/billing/entitlements'
import { upgradePrice } from '@/lib/billing/razorpay'

export async function GET(request: Request) {
  try {
    const { accountId } = await requireRole('admin')
    const code = new URL(request.url).searchParams.get('plan')
    if (!code || !Object.hasOwn(PLANS, code)) return NextResponse.json({ error: 'Choose a higher plan' }, { status: 400 })
    const { data: base, error } = await billingAdmin().from('account_subscriptions')
      .select('plan,status,paid_until').eq('account_id', accountId).maybeSingle()
    if (error) throw error
    if (!entitlementsAt(base, []).active || !base?.paid_until ||
        PLANS[code as Plan].monthlyPaise <= PLANS[base.plan as Plan].monthlyPaise) {
      return NextResponse.json({ error: 'An active lower plan is required for an upgrade' }, { status: 409 })
    }
    return NextResponse.json({ amount: upgradePrice(base.plan as Plan, code as Plan, base.paid_until), fromPlan: base.plan, paidUntil: base.paid_until }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) { return toErrorResponse(error) }
}
