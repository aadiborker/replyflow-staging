import { NextResponse } from 'next/server'
import { billingAdmin } from '@/lib/billing/server'
import { testKeys, validSignature } from '@/lib/billing/razorpay'

const handled = new Set(['subscription.charged', 'subscription.pending', 'subscription.halted', 'subscription.cancelled', 'subscription.completed'])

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
  let event: { event?: string; payload?: { subscription?: { entity?: { id?: string; plan_id?: string; quantity?: number; current_end?: number } }; payment?: { entity?: { status?: string } } } }
  try { event = JSON.parse(raw) } catch { return NextResponse.json({ error: 'Invalid event body' }, { status: 400 }) }
  if (!event.event || !handled.has(event.event)) return NextResponse.json({ ignored: true })
  const sub = event.payload?.subscription?.entity
  if (!sub?.id?.startsWith('sub_') || !sub.plan_id) return NextResponse.json({ error: 'Missing subscription' }, { status: 400 })
  const db = billingAdmin()
  const { data: intent, error: lookupError } = await db.from('billing_checkout_intents')
    .select('razorpay_plan_id,quantity').eq('razorpay_subscription_id', sub.id).maybeSingle()
  if (lookupError || !intent) return NextResponse.json({ error: 'Subscription mapping unavailable' }, { status: 503 })
  if (intent.razorpay_plan_id !== sub.plan_id || intent.quantity !== sub.quantity) {
    return NextResponse.json({ error: 'Subscription does not match Checkout' }, { status: 400 })
  }
  let paidUntil: string | null = null
  if (event.event === 'subscription.charged') {
    if (event.payload?.payment?.entity?.status !== 'captured' ||
        !Number.isSafeInteger(sub.current_end) || sub.current_end! * 1000 <= Date.now()) {
      return NextResponse.json({ error: 'Charge is not captured for a future period' }, { status: 422 })
    }
    paidUntil = new Date(sub.current_end! * 1000).toISOString()
  }
  const { error } = await db.rpc('apply_razorpay_billing_event', {
    p_event_id: eventId, p_subscription_id: sub.id,
    p_event_type: event.event, p_paid_until: paidUntil,
  })
  if (error) {
    console.error('[billing/razorpay/webhook] apply failed:', error)
    return NextResponse.json({ error: 'Could not apply billing event' }, { status: 503 })
  }
  return NextResponse.json({ ok: true })
}
