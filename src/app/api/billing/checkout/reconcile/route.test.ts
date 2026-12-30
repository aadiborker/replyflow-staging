import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ requireRole: vi.fn(), billingAdmin: vi.fn(), testKeys: vi.fn(), razorpayApi: vi.fn() }))
vi.mock('@/lib/auth/account', () => ({ requireRole: mocks.requireRole, toErrorResponse: () => Response.json({ error: 'Internal server error' }, { status: 500 }) }))
vi.mock('@/lib/billing/server', () => ({ billingAdmin: mocks.billingAdmin }))
vi.mock('@/lib/billing/razorpay', () => ({ testKeys: mocks.testKeys, razorpayApi: mocks.razorpayApi }))
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: () => ({ success: true }), rateLimitResponse: vi.fn(), RATE_LIMITS: { adminAction: {} } }))
import { POST } from './route'

describe('captured Checkout recovery', () => {
  const orderId = 'order_abc'
  const paymentId = 'pay_abc'
  const rpc = vi.fn()
  beforeEach(() => {
    Object.values(mocks).forEach(mock => mock.mockReset())
    rpc.mockReset()
    mocks.requireRole.mockResolvedValue({ accountId: 'own-account', userId: 'owner' })
    mocks.testKeys.mockReturnValue({ id: 'rzp_test_abc' })
    const query = { eq: () => query, order: () => query, limit: async () => ({ data: [{ razorpay_order_id: orderId, amount_paise: 150000 }], error: null }) }
    mocks.billingAdmin.mockReturnValue({ from: () => ({ select: () => query }), rpc })
    rpc.mockResolvedValue({ data: true, error: null })
  })

  it('applies only a captured payment matching the account order and amount', async () => {
    mocks.razorpayApi.mockResolvedValueOnce({ items: [{ id: paymentId, order_id: orderId, amount: 1, currency: 'INR', status: 'captured' }] })
    expect(await (await POST()).json()).toEqual({ applied: 0 })
    expect(rpc).not.toHaveBeenCalled()
    mocks.razorpayApi.mockResolvedValueOnce({ items: [{ id: paymentId, order_id: orderId, amount: 150000, currency: 'INR', status: 'captured' }] })
    expect(await (await POST()).json()).toEqual({ applied: 1 })
    expect(rpc).toHaveBeenCalledWith('apply_razorpay_order_payment', { p_order_id: orderId, p_payment_id: paymentId, p_event_id: `reconcile:${paymentId}` })
  })
})
