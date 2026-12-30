import { createHmac } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ requireRole: vi.fn(), billingAdmin: vi.fn(), testKeys: vi.fn(), razorpayApi: vi.fn() }))
vi.mock('@/lib/auth/account', () => ({ requireRole: mocks.requireRole, toErrorResponse: () => new Response('error', { status: 500 }) }))
vi.mock('@/lib/billing/server', () => ({ billingAdmin: mocks.billingAdmin }))
vi.mock('@/lib/billing/razorpay', async importOriginal => ({ ...(await importOriginal<object>()), testKeys: mocks.testKeys, razorpayApi: mocks.razorpayApi }))
import { POST } from './route'

describe('one-time Checkout verification', () => {
  const orderId = 'order_abc'
  const paymentId = 'pay_abc'
  beforeEach(() => {
    Object.values(mocks).forEach(mock => mock.mockReset())
    mocks.requireRole.mockResolvedValue({ accountId: 'own-account' })
    mocks.testKeys.mockReturnValue({ secret: 'test-secret' })
  })

  it('requires a captured payment for the mapped amount and order', async () => {
    const query = { eq: () => query, maybeSingle: async () => ({ data: { id: 'intent-1', amount_paise: 150000 }, error: null }) }
    const rpc = vi.fn().mockResolvedValue({ error: null })
    mocks.billingAdmin.mockReturnValue({ from: () => ({ select: () => query }), rpc })
    const signature = createHmac('sha256', 'test-secret').update(`${orderId}|${paymentId}`).digest('hex')
    const request = () => new Request('https://staging.test/api/billing/checkout/verify', { method: 'POST', body: JSON.stringify({ razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature }) })
    mocks.razorpayApi.mockResolvedValueOnce({ order_id: orderId, amount: 1, currency: 'INR', status: 'captured' })
    expect((await POST(request())).status).toBe(400)
    expect(rpc).not.toHaveBeenCalled()
    mocks.razorpayApi.mockResolvedValueOnce({ order_id: orderId, amount: 150000, currency: 'INR', status: 'captured' })
    expect((await POST(request())).status).toBe(200)
    expect(rpc).toHaveBeenCalledWith('apply_razorpay_order_payment', { p_order_id: orderId, p_payment_id: paymentId, p_event_id: `checkout:${paymentId}` })
  })
})
