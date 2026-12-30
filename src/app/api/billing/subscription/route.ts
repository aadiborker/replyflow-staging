import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { billingAdmin } from '@/lib/billing/server'
import { razorpayApi } from '@/lib/billing/razorpay'

export async function PATCH() {
  try {
    const { accountId, userId } = await requireRole('admin')
    const db = billingAdmin()
    const { data: current, error: lookupError } = await db.from('account_subscriptions')
      .select('paid_until,cancel_at_period_end,razorpay_subscription_id')
      .eq('account_id', accountId).maybeSingle()
    if (lookupError) throw lookupError
    if (!current) return NextResponse.json({ error: 'Subscription not found' }, { status: 404 })
    if (current.cancel_at_period_end) return NextResponse.json({ subscription: current })
    if (!current.razorpay_subscription_id) return NextResponse.json({ error: 'Plan has no Razorpay renewal to cancel' }, { status: 409 })
    const cancelled = await razorpayApi<{ id: string }>(`/subscriptions/${current.razorpay_subscription_id}/cancel`, 'POST', { cancel_at_cycle_end: true })
    if (cancelled.id !== current.razorpay_subscription_id) throw new Error('Razorpay cancellation did not match plan')
    const { data, error } = await db.from('account_subscriptions')
      .update({ cancel_at_period_end: true, updated_at: new Date().toISOString() })
      .eq('account_id', accountId).eq('razorpay_subscription_id', current.razorpay_subscription_id)
      .select('paid_until,cancel_at_period_end').single()
    if (error) throw error
    const { error: auditError } = await db.from('billing_audit').insert({
      account_id: accountId, actor_user_id: userId, action: 'plan_cancel_at_period_end', details: {},
    })
    if (auditError) console.error('[billing/subscription] audit insert failed:', auditError)
    return NextResponse.json({ subscription: data })
  } catch (error) {
    return toErrorResponse(error)
  }
}
