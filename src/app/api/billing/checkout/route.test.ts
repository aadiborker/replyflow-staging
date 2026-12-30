import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(), billingAdmin: vi.fn(), testKeys: vi.fn(), verifiedPlan: vi.fn(), razorpayApi: vi.fn(),
}))
vi.mock('@/lib/auth/account', () => ({ requireRole: mocks.requireRole, toErrorResponse: () => new Response('error', { status: 500 }) }))
vi.mock('@/lib/billing/server', () => ({ billingAdmin: mocks.billingAdmin }))
vi.mock('@/lib/billing/razorpay', () => ({ testKeys: mocks.testKeys, verifiedPlan: mocks.verifiedPlan, razorpayApi: mocks.razorpayApi }))
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: () => ({ success: true }), rateLimitResponse: vi.fn(), RATE_LIMITS: { adminAction: {} } }))
import { POST } from './route'

const request = (code: string) => new Request('https://staging.test/api/billing/checkout', {
  method: 'POST', body: JSON.stringify({ type: 'plan', code }),
})

describe('monthly Checkout creation', () => {
  beforeEach(() => {
    Object.values(mocks).forEach(mock => mock.mockReset())
    mocks.requireRole.mockResolvedValue({ accountId: 'own-account', userId: 'owner' })
    mocks.testKeys.mockReturnValue({ id: 'rzp_test_abc' })
  })

  it('rejects an unknown plan before making provider or database calls', async () => {
    expect((await POST(request('__proto__'))).status).toBe(400)
    expect(mocks.billingAdmin).not.toHaveBeenCalled()
    expect(mocks.razorpayApi).not.toHaveBeenCalled()
  })

  it('creates a mapped subscription without granting access', async () => {
    const insert = vi.fn().mockReturnValue({ select: () => ({ single: async () => ({ data: { id: 'intent-1' }, error: null }) }) })
    const update = vi.fn().mockReturnValue({ eq: async () => ({ error: null }) })
    const from = vi.fn((name: string) => {
      if (name === 'account_subscriptions') return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }
      if (name === 'account_addons') return { select: () => ({ eq: async () => ({ data: [], error: null }) }) }
      const query = { eq: () => query, in: () => query, maybeSingle: async () => ({ data: null, error: null }) }
      return { select: () => query, insert, update }
    })
    mocks.billingAdmin.mockReturnValue({ from })
    mocks.verifiedPlan.mockResolvedValue('plan_basic')
    mocks.razorpayApi.mockResolvedValue({ id: 'sub_abc' })
    const response = await POST(request('basic'))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ keyId: 'rzp_test_abc', subscriptionId: 'sub_abc' })
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ account_id: 'own-account', item_type: 'plan', item_code: 'basic', razorpay_plan_id: 'plan_basic' }))
    expect(mocks.razorpayApi).toHaveBeenCalledWith('/subscriptions', 'POST', expect.objectContaining({ plan_id: 'plan_basic', quantity: 1 }))
    expect(update).toHaveBeenCalledWith({ state: 'ready', razorpay_subscription_id: 'sub_abc' })
    expect(from).not.toHaveBeenCalledWith('billing_events')
  })
})
