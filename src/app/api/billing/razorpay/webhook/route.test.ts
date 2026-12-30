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
    const response = await POST(request('{"event":"subscription.charged"}', '0'.repeat(64)))
    expect(response.status).toBe(401)
    expect(mocks.billingAdmin).not.toHaveBeenCalled()
  })

  it('applies a captured charge with the mapped monthly plan', async () => {
    vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_test_abc')
    vi.stubEnv('RAZORPAY_KEY_SECRET', 'api-secret')
    vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', 'webhook-secret')
    const end = Math.floor(Date.now() / 1000) + 86400
    const body = JSON.stringify({ event: 'subscription.charged', payload: {
      subscription: { entity: { id: 'sub_abc', plan_id: 'plan_basic', quantity: 1, current_end: end } },
      payment: { entity: { status: 'captured' } },
    } })
    const signature = createHmac('sha256', 'webhook-secret').update(body).digest('hex')
    const maybeSingle = vi.fn().mockResolvedValue({ data: { razorpay_plan_id: 'plan_basic', quantity: 1 }, error: null })
    const eq = vi.fn().mockReturnValue({ maybeSingle })
    const select = vi.fn().mockReturnValue({ eq })
    const rpc = vi.fn().mockResolvedValue({ error: null })
    mocks.billingAdmin.mockReturnValue({ from: vi.fn().mockReturnValue({ select }), rpc })
    const response = await POST(request(body, signature))
    expect(response.status).toBe(200)
    expect(rpc).toHaveBeenCalledWith('apply_razorpay_billing_event', expect.objectContaining({
      p_event_id: 'evt_1', p_subscription_id: 'sub_abc', p_event_type: 'subscription.charged',
      p_paid_until: new Date(end * 1000).toISOString(),
    }))
  })
})
