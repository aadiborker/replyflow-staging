import { NextResponse } from 'next/server'
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'
import { billingAdmin } from '@/lib/billing/server'
import { entitlementsAt } from '@/lib/billing/entitlements'
import type { Addon, Plan } from '@/lib/billing/catalog'
import { testCheckoutConfigured } from '@/lib/billing/razorpay'
import { paymentReminder } from '@/lib/billing/reminder'

export async function GET() {
  try {
    const { accountId } = await getCurrentAccount()
    const db = billingAdmin()
    const [subscriptionResult, addonResult] = await Promise.all([
      db.from('account_subscriptions').select('plan,status,billing_interval,paid_until,cancel_at_period_end,razorpay_subscription_id').eq('account_id', accountId).maybeSingle(),
      db.from('account_addons').select('addon,quantity,paid_until,cancel_at_period_end').eq('account_id', accountId),
    ])
    if (subscriptionResult.error || addonResult.error) throw subscriptionResult.error ?? addonResult.error
    const subscription = subscriptionResult.data as {plan: Plan; status: 'active' | 'past_due' | 'cancelled' | 'expired'; billing_interval: string; paid_until: string | null; cancel_at_period_end: boolean; razorpay_subscription_id: string | null} | null
    const addons = (addonResult.data ?? []) as {addon: Addon; quantity: number; paid_until: string; cancel_at_period_end: boolean}[]
    return NextResponse.json({ accountId, subscription, addons, entitlements: entitlementsAt(subscription, addons), reminder: paymentReminder(subscription, addons), checkoutConfigured: testCheckoutConfigured() })
  } catch (error) {
    return toErrorResponse(error)
  }
}
