import { createHmac, timingSafeEqual } from 'node:crypto'
import { ADDONS, PLANS, type Addon, type Plan } from './catalog'

export type Purchase = { type: 'plan'; code: Plan } | { type: 'addon'; code: Addon }

export function testKeys() {
  const id = process.env.RAZORPAY_KEY_ID
  const secret = process.env.RAZORPAY_KEY_SECRET
  if (!id?.startsWith('rzp_test_') || !secret) throw new Error('Razorpay Test Mode is not configured')
  return { id, secret }
}

export function testCheckoutConfigured() {
  try {
    testKeys()
    return !!process.env.RAZORPAY_WEBHOOK_SECRET
  } catch { return false }
}

export function price(purchase: Purchase) {
  return purchase.type === 'plan' ? PLANS[purchase.code].monthlyPaise : ADDONS[purchase.code].monthlyPaise
}

export function upgradePrice(from: Plan, to: Plan, paidUntil: string, now = new Date()) {
  const difference = PLANS[to].monthlyPaise - PLANS[from].monthlyPaise
  const remaining = new Date(paidUntil).getTime() - now.getTime()
  if (difference <= 0 || remaining <= 0) throw new Error('Upgrade period is no longer available')
  const end = new Date(paidUntil)
  const previousMonth = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 0))
  const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 1, Math.min(end.getUTCDate(), previousMonth.getUTCDate()), end.getUTCHours(), end.getUTCMinutes(), end.getUTCSeconds(), end.getUTCMilliseconds()))
  const period = end.getTime() - start.getTime()
  const day = 86400_000
  return Math.max(100, Math.ceil(difference * Math.ceil(remaining / day) / Math.ceil(period / day)))
}

export async function razorpayApi<T>(path: string, method: 'GET' | 'POST' = 'GET', body?: object): Promise<T> {
  const { id, secret } = testKeys()
  const response = await fetch(`https://api.razorpay.com/v1${path}`, {
    method,
    headers: { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000),
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(`Razorpay request failed (${response.status})`)
  return response.json() as Promise<T>
}

export function validSignature(message: string, signature: string | null, secret: string) {
  if (!signature || !/^[a-f0-9]{64}$/i.test(signature)) return false
  const expected = createHmac('sha256', secret).update(message).digest()
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'))
}
