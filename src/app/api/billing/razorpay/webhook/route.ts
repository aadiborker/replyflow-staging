import { NextResponse } from 'next/server'
import { billingAdmin } from '@/lib/billing/server'
import { testKeys, validSignature } from '@/lib/billing/razorpay'

export async function POST(request: Request) {
  let secret: string
  try {
    testKeys()
    secret = process.env.RAZORPAY_WEBHOOK_SECRET || ''
    if (!secret) throw new Error('Missing webhook secret')
  } catch {
    return NextResponse.json({ error: 'Test webhook is not configured' }, { status: 503 })
  }
  const raw = await request.text()
  if (!validSignature(raw, request.headers.get('x-razorpay-signature'), secret)) {
    return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 401 })
  }
  const eventId = request.headers.get('x-razorpay-event-id')
  if (!eventId || eventId.length > 200) return NextResponse.json({ error: 'Missing event ID' }, { status: 400 })
  let event: { event?: string; payload?: { payment?: { entity?: { id?: string; order_id?: string; status?: string; amount?: number; currency?: string } } } }
  try { event = JSON.parse(raw) } catch { return NextResponse.json({ error: 'Invalid event body' }, { status: 400 }) }
  if (event.event !== 'payment.captured') return NextResponse.json({ ignored: true })
  const payment = event.payload?.payment?.entity
  if (!payment?.id?.startsWith('pay_') || !payment.order_id?.startsWith('order_') || payment.status !== 'captured') {
    return NextResponse.json({ error: 'Missing captured order payment' }, { status: 400 })
  }
  const db = billingAdmin()
  const { data: intent, error: lookupError } = await db.from('billing_checkout_intents')
    .select('amount_paise').eq('razorpay_order_id', payment.order_id).maybeSingle()
  if (lookupError || !intent) return NextResponse.json({ error: 'Order mapping unavailable' }, { status: 503 })
  if (intent.amount_paise !== payment.amount || payment.currency !== 'INR') {
    return NextResponse.json({ error: 'Payment does not match order' }, { status: 400 })
  }
  const { error } = await db.rpc('apply_razorpay_order_payment', {
    p_order_id: payment.order_id, p_payment_id: payment.id, p_event_id: eventId,
  })
  if (error) {
    console.error('[billing/razorpay/webhook] apply failed:', error)
    return NextResponse.json({ error: 'Could not apply billing event' }, { status: 503 })
  }
  return NextResponse.json({ ok: true })
}
