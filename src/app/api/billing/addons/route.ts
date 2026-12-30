import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { billingAdmin } from '@/lib/billing/server'
import { ADDONS, type Addon } from '@/lib/billing/catalog'

export async function PATCH(request: Request) {
  try {
    const { accountId, userId } = await requireRole('admin')
    const body = await request.json().catch(() => null)
    const addon = body?.addon
    if (typeof addon !== 'string' || !(addon in ADDONS)) {
      return NextResponse.json({ error: 'Invalid add-on' }, { status: 400 })
    }
    const db = billingAdmin()
    const { data, error } = await db.from('account_addons')
      .update({ cancel_at_period_end: true, updated_at: new Date().toISOString() })
      .eq('account_id', accountId).eq('addon', addon as Addon)
      .select('addon,paid_until,cancel_at_period_end').maybeSingle()
    if (error) throw error
    if (!data) return NextResponse.json({ error: 'Add-on not found' }, { status: 404 })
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
