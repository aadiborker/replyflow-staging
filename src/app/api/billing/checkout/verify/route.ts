import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { billingAdmin } from '@/lib/billing/server'
import { razorpayApi, testKeys, validSignature } from '@/lib/billing/razorpay'

export async function POST(request: Request) {
  try {
    const { accountId } = await requireRole('admin')
    const body = await request.json().catch(() => null)
    const orderId = body?.razorpay_order_id
    const paymentId = body?.razorpay_payment_id
    if (typeof orderId !== 'string' || !/^order_[A-Za-z0-9]+$/.test(orderId) ||
        typeof paymentId !== 'string' || !/^pay_[A-Za-z0-9]+$/.test(paymentId)) {
      return NextResponse.json({ error: 'Invalid Checkout response' }, { status: 400 })
    }
    const db = billingAdmin()
    const { data: intent, error } = await db.from('billing_checkout_intents')
      .select('id,amount_paise').eq('account_id', accountId).eq('razorpay_order_id', orderId).maybeSingle()
    if (error) throw error
    if (!intent) return NextResponse.json({ error: 'Unknown Checkout order' }, { status: 404 })
    const { secret } = testKeys()
    if (!validSignature(`${orderId}|${paymentId}`, body?.razorpay_signature, secret)) {
      return NextResponse.json({ error: 'Invalid Checkout signature' }, { status: 400 })
    }
    const payment = await razorpayApi<{ order_id: string; status: string; amount: number; currency: string }>(`/payments/${paymentId}`)
    if (payment.order_id !== orderId || payment.amount !== intent.amount_paise || payment.currency !== 'INR') {
      return NextResponse.json({ error: 'Payment does not match Checkout order' }, { status: 400 })
    }
    if (payment.status !== 'captured') {
      return NextResponse.json({ verified: true, captured: false, message: 'Payment is awaiting capture. Use Check payment status shortly.' })
    }
    const applied = await db.rpc('apply_razorpay_order_payment', {
      p_order_id: orderId, p_payment_id: paymentId, p_event_id: `checkout:${paymentId}`,
    })
    if (applied.error) throw applied.error
    return NextResponse.json({ verified: true, captured: true, message: 'Payment confirmed. Your plan or add-on has been updated.' })
  } catch (error) {
    return toErrorResponse(error)
  }
}
