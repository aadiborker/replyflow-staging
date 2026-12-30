import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { billingAdmin } from '@/lib/billing/server'
import { ADDONS, type Addon } from '@/lib/billing/catalog'
import { razorpayApi } from '@/lib/billing/razorpay'

export async function PATCH(request: Request) {
  try {
    const { accountId, userId } = await requireRole('admin')
    const body = await request.json().catch(() => null)
    const addon = body?.addon
    if (typeof addon !== 'string' || !Object.hasOwn(ADDONS, addon)) {
      return NextResponse.json({ error: 'Invalid add-on' }, { status: 400 })
    }
    const db = billingAdmin()
    const { data: current, error: lookupError } = await db.from('account_addons')
      .select('id,addon,paid_until,cancel_at_period_end,razorpay_subscription_id')
      .eq('account_id', accountId).eq('addon', addon as Addon).maybeSingle()
    if (lookupError) throw lookupError
    if (!current) return NextResponse.json({ error: 'Add-on not found' }, { status: 404 })
    if (current.cancel_at_period_end) return NextResponse.json({ addon: current })
    if (!current.razorpay_subscription_id) return NextResponse.json({ error: 'Add-on has no Razorpay renewal to cancel' }, { status: 409 })
    const cancelled = await razorpayApi<{ id: string }>(`/subscriptions/${current.razorpay_subscription_id}/cancel`, 'POST', { cancel_at_cycle_end: true })
    if (cancelled.id !== current.razorpay_subscription_id) throw new Error('Razorpay cancellation did not match add-on')
    const { data, error } = await db.from('account_addons')
      .update({ cancel_at_period_end: true, updated_at: new Date().toISOString() })
      .eq('id', current.id).eq('account_id', accountId)
      .select('addon,paid_until,cancel_at_period_end').single()
    if (error) throw error
    const { error: auditError } = await db.from('billing_audit').insert({
      account_id: accountId, actor_user_id: userId, action: 'addon_cancel_at_period_end',
      details: { addon },
    })
    if (auditError) console.error('[billing/addons] audit insert failed:', auditError)
    return NextResponse.json({ addon: data })
  } catch (error) {
    return toErrorResponse(error)
  }
}
