import { createHmac, timingSafeEqual } from 'node:crypto'
import { ADDONS, PLANS, type Addon, type Plan } from './catalog'

export type Purchase = { type: 'plan'; code: Plan } | { type: 'addon'; code: Addon }

const planEnv = {
  basic: 'RAZORPAY_PLAN_BASIC', pro: 'RAZORPAY_PLAN_PRO', premium: 'RAZORPAY_PLAN_PREMIUM',
  visual_flows: 'RAZORPAY_PLAN_VISUAL_FLOWS', ai_agent: 'RAZORPAY_PLAN_AI_AGENT', extra_agent: 'RAZORPAY_PLAN_EXTRA_AGENT',
} as const

export function testKeys() {
  const id = process.env.RAZORPAY_KEY_ID
  const secret = process.env.RAZORPAY_KEY_SECRET
  if (!id?.startsWith('rzp_test_') || !secret) throw new Error('Razorpay Test Mode is not configured')
  return { id, secret }
}

export function testCheckoutConfigured() {
  try {
    testKeys()
    return !!process.env.RAZORPAY_WEBHOOK_SECRET && Object.values(planEnv).every(name => process.env[name]?.startsWith('plan_'))
  } catch { return false }
}

export function planId(purchase: Purchase) {
  const id = process.env[planEnv[purchase.code]]
  if (!id?.startsWith('plan_')) throw new Error(`Missing test plan for ${purchase.code}`)
  return id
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

export async function verifiedPlan(purchase: Purchase) {
  const id = planId(purchase)
  const plan = await razorpayApi<{ period: string; interval: number; item: { amount: number; currency: string } }>(`/plans/${id}`)
  const amount = purchase.type === 'plan' ? PLANS[purchase.code].monthlyPaise : ADDONS[purchase.code].monthlyPaise
  if (plan.period !== 'monthly' || plan.interval !== 1 || plan.item?.currency !== 'INR' || plan.item.amount !== amount) {
    throw new Error(`Razorpay test plan ${id} does not match ReplyFlow monthly pricing`)
  }
  return id
}

export function validSignature(message: string, signature: string | null, secret: string) {
  if (!signature || !/^[a-f0-9]{64}$/i.test(signature)) return false
  const expected = createHmac('sha256', secret).update(message).digest()
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'))
}
