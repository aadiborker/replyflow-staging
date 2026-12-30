import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { billingAdmin } from '@/lib/billing/server'
import { testKeys, validSignature } from '@/lib/billing/razorpay'

export async function POST(request: Request) {
  try {
    const { accountId } = await requireRole('admin')
    const body = await request.json().catch(() => null)
    const subscriptionId = body?.razorpay_subscription_id
    const paymentId = body?.razorpay_payment_id
    if (typeof subscriptionId !== 'string' || !/^sub_[A-Za-z0-9]+$/.test(subscriptionId) ||
        typeof paymentId !== 'string' || !/^pay_[A-Za-z0-9]+$/.test(paymentId)) {
      return NextResponse.json({ error: 'Invalid Checkout response' }, { status: 400 })
    }
    const { data: intent, error } = await billingAdmin().from('billing_checkout_intents')
      .select('id').eq('account_id', accountId).eq('razorpay_subscription_id', subscriptionId).maybeSingle()
    if (error) throw error
    if (!intent) return NextResponse.json({ error: 'Unknown Checkout subscription' }, { status: 404 })
    const { secret } = testKeys()
    if (!validSignature(`${paymentId}|${subscriptionId}`, body?.razorpay_signature, secret)) {
      return NextResponse.json({ error: 'Invalid Checkout signature' }, { status: 400 })
    }
    return NextResponse.json({ verified: true, message: 'Payment verified. Waiting for the billing webhook to update access.' })
  } catch (error) {
    return toErrorResponse(error)
  }
}
