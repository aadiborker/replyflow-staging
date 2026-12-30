import { createHmac } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ billingAdmin: vi.fn() }))
vi.mock('@/lib/billing/server', () => ({ billingAdmin: mocks.billingAdmin }))
import { POST } from './route'

afterEach(() => { vi.unstubAllEnvs(); mocks.billingAdmin.mockReset() })

function request(body: string, signature: string) {
  return new Request('https://staging.test/api/billing/razorpay/webhook', {
    method: 'POST', body,
    headers: { 'x-razorpay-signature': signature, 'x-razorpay-event-id': 'evt_1' },
  })
}

describe('Razorpay webhook', () => {
  it('rejects a tampered body before any database access', async () => {
    vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_test_abc')
    vi.stubEnv('RAZORPAY_KEY_SECRET', 'api-secret')
    vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', 'webhook-secret')
    const response = await POST(request('{"event":"payment.captured"}', '0'.repeat(64)))
    expect(response.status).toBe(401)
    expect(mocks.billingAdmin).not.toHaveBeenCalled()
  })

  it('applies a captured order payment with its mapped price', async () => {
    vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_test_abc')
    vi.stubEnv('RAZORPAY_KEY_SECRET', 'api-secret')
    vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', 'webhook-secret')
    const body = JSON.stringify({ event: 'payment.captured', payload: {
      payment: { entity: { id: 'pay_abc', order_id: 'order_abc', amount: 150000, currency: 'INR', status: 'captured' } },
    } })
    const signature = createHmac('sha256', 'webhook-secret').update(body).digest('hex')
    const maybeSingle = vi.fn().mockResolvedValue({ data: { amount_paise: 150000 }, error: null })
    const eq = vi.fn().mockReturnValue({ maybeSingle })
    const select = vi.fn().mockReturnValue({ eq })
    const rpc = vi.fn().mockResolvedValue({ error: null })
    mocks.billingAdmin.mockReturnValue({ from: vi.fn().mockReturnValue({ select }), rpc })
    const response = await POST(request(body, signature))
    expect(response.status).toBe(200)
    expect(rpc).toHaveBeenCalledWith('apply_razorpay_order_payment', expect.objectContaining({
      p_event_id: 'evt_1', p_order_id: 'order_abc', p_payment_id: 'pay_abc',
    }))
  })
})
