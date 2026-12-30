import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { billingAdmin } from '@/lib/billing/server'
import { razorpayApi, testKeys } from '@/lib/billing/razorpay'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'

type Payment = { id: string; order_id: string; status: string; amount: number; currency: string }

export async function POST() {
  try {
    const { accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`billing:reconcile:${userId}`, RATE_LIMITS.adminAction)
    if (!limit.success) return rateLimitResponse(limit)
    testKeys()
    const db = billingAdmin()
    const { data: intents, error } = await db.from('billing_checkout_intents')
      .select('razorpay_order_id,amount_paise').eq('account_id', accountId)
      .eq('state', 'ready').order('created_at', { ascending: false }).limit(10)
    if (error) throw error
    let applied = 0
    for (const intent of intents ?? []) {
      if (!/^order_[A-Za-z0-9]+$/.test(intent.razorpay_order_id ?? '') || !intent.amount_paise) continue
      const payments = await razorpayApi<{ items: Payment[] }>(`/orders/${intent.razorpay_order_id}/payments`)
      const captured = payments.items?.find(payment => payment.status === 'captured' &&
        payment.order_id === intent.razorpay_order_id && payment.amount === intent.amount_paise &&
        payment.currency === 'INR' && /^pay_[A-Za-z0-9]+$/.test(payment.id))
      if (!captured) continue
      const result = await db.rpc('apply_razorpay_order_payment', {
        p_order_id: intent.razorpay_order_id, p_payment_id: captured.id,
        p_event_id: `reconcile:${captured.id}`,
      })
      if (result.error) throw result.error
      if (result.data) applied++
    }
    return NextResponse.json({ applied })
  } catch (error) {
    return toErrorResponse(error)
  }
}
