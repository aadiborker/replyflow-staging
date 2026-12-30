import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(), billingAdmin: vi.fn(), testKeys: vi.fn(), price: vi.fn(), upgradePrice: vi.fn(), razorpayApi: vi.fn(),
}))
vi.mock('@/lib/auth/account', () => ({ requireRole: mocks.requireRole, toErrorResponse: () => new Response('error', { status: 500 }) }))
vi.mock('@/lib/billing/server', () => ({ billingAdmin: mocks.billingAdmin }))
vi.mock('@/lib/billing/razorpay', () => ({ testKeys: mocks.testKeys, price: mocks.price, upgradePrice: mocks.upgradePrice, razorpayApi: mocks.razorpayApi }))
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: () => ({ success: true }), rateLimitResponse: vi.fn(), RATE_LIMITS: { adminAction: {} } }))
import { POST } from './route'

const request = (code: string, quote?: object) => new Request('https://staging.test/api/billing/checkout', {
  method: 'POST', body: JSON.stringify({ type: 'plan', code, quote }),
})

describe('monthly Checkout creation', () => {
  beforeEach(() => {
    Object.values(mocks).forEach(mock => mock.mockReset())
    mocks.requireRole.mockResolvedValue({ accountId: 'own-account', userId: 'owner' })
    mocks.testKeys.mockReturnValue({ id: 'rzp_test_abc' })
    mocks.price.mockReturnValue(150000)
  })

  it('rejects an unknown plan before making provider or database calls', async () => {
    expect((await POST(request('__proto__'))).status).toBe(400)
    expect(mocks.billingAdmin).not.toHaveBeenCalled()
    expect(mocks.razorpayApi).not.toHaveBeenCalled()
  })

  it('creates a mapped one-time order without granting access', async () => {
    const insert = vi.fn().mockReturnValue({ select: () => ({ single: async () => ({ data: { id: 'intent-1' }, error: null }) }) })
    const update = vi.fn().mockReturnValue({ eq: async () => ({ error: null }) })
    const from = vi.fn((name: string) => {
      if (name === 'account_subscriptions') return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }
      if (name === 'account_addons') return { select: () => ({ eq: async () => ({ data: [], error: null }) }) }
      const query = { eq: () => query, in: () => query, maybeSingle: async () => ({ data: null, error: null }) }
      return { select: () => query, insert, update }
    })
    mocks.billingAdmin.mockReturnValue({ from })
    mocks.razorpayApi.mockResolvedValue({ id: 'order_abc' })
    const response = await POST(request('basic'))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ keyId: 'rzp_test_abc', orderId: 'order_abc', amount: 150000 })
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ account_id: 'own-account', item_type: 'plan', item_code: 'basic', amount_paise: 150000 }))
    expect(mocks.razorpayApi).toHaveBeenCalledWith('/orders', 'POST', expect.objectContaining({ amount: 150000, currency: 'INR' }))
    expect(update).toHaveBeenCalledWith({ state: 'ready', razorpay_order_id: 'order_abc' })
    expect(from).not.toHaveBeenCalledWith('billing_events')
  })

  it('quotes a higher plan against the existing paid-through date', async () => {
    const base = { plan: 'basic', status: 'active', paid_until: '2027-01-30T00:00:00Z' }
    const insert = vi.fn().mockReturnValue({ select: () => ({ single: async () => ({ data: { id: 'intent-2' }, error: null }) }) })
    const update = vi.fn().mockReturnValue({ eq: async () => ({ error: null }) })
    const from = vi.fn((name: string) => {
      if (name === 'account_subscriptions') return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: base, error: null }) }) }) }
      if (name === 'account_addons') return { select: () => ({ eq: async () => ({ data: [], error: null }) }) }
      const query = { eq: () => query, in: () => query, maybeSingle: async () => ({ data: null, error: null }) }
      return { select: () => query, insert, update }
    })
    mocks.billingAdmin.mockReturnValue({ from })
    mocks.price.mockReturnValue(350000)
    mocks.upgradePrice.mockReturnValue(123456)
    mocks.razorpayApi.mockResolvedValue({ id: 'order_upgrade' })
    const quote = { amount: 123456, fromPlan: 'basic', paidUntil: base.paid_until }
    const response = await POST(request('pro', quote))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ keyId: 'rzp_test_abc', orderId: 'order_upgrade', amount: 123456 })
    expect(mocks.upgradePrice).toHaveBeenCalledWith('basic', 'pro', base.paid_until)
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ amount_paise: 123456, upgrade_from_plan: 'basic', upgrade_paid_until: base.paid_until }))
    expect((await POST(request('pro', { ...quote, amount: 1 }))).status).toBe(409)
  })
})
