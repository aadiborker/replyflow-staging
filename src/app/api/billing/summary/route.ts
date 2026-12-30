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
    const [subscriptionResult, addonResult, pendingResult] = await Promise.all([
      db.from('account_subscriptions').select('plan,status,billing_interval,paid_until,cancel_at_period_end,razorpay_subscription_id').eq('account_id', accountId).maybeSingle(),
      db.from('account_addons').select('addon,quantity,paid_until,cancel_at_period_end').eq('account_id', accountId),
      db.from('billing_checkout_intents').select('item_type,item_code').eq('account_id', accountId).eq('state', 'ready'),
    ])
    const queryError = subscriptionResult.error ?? addonResult.error ?? pendingResult.error
    if (queryError) {
      console.error('[billing/summary] database query failed:', queryError)
      if (['PGRST204', 'PGRST205', '42P01', '42703'].includes(queryError.code)) {
        return NextResponse.json({ error: 'Billing tables are missing or outdated in staging Supabase. Apply migrations through 105.' }, { status: 503 })
      }
      throw queryError
    }
    const subscription = subscriptionResult.data as {plan: Plan; status: 'active' | 'past_due' | 'cancelled' | 'expired'; billing_interval: string; paid_until: string | null; cancel_at_period_end: boolean; razorpay_subscription_id: string | null} | null
    const addons = (addonResult.data ?? []) as {addon: Addon; quantity: number; paid_until: string; cancel_at_period_end: boolean}[]
    return NextResponse.json({ accountId, subscription, addons, entitlements: entitlementsAt(subscription, addons), reminder: paymentReminder(subscription, addons), pendingCheckout: (pendingResult.data?.length ?? 0) > 0, pendingPurchases: pendingResult.data ?? [], checkoutConfigured: testCheckoutConfigured() })
  } catch (error) {
    if (error instanceof Error && /supabaseKey is required|supabaseUrl is required/.test(error.message)) {
      return NextResponse.json({ error: 'Staging Vercel is missing the Supabase service-role key or URL.' }, { status: 503 })
    }
    return toErrorResponse(error)
  }
}
