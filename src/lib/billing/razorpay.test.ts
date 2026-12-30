import { createHmac } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { testKeys, validSignature, verifiedPlan } from './razorpay'

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

describe('Razorpay Test Mode boundaries', () => {
  it('rejects live keys and invalid webhook signatures', () => {
    vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_live_abc')
    vi.stubEnv('RAZORPAY_KEY_SECRET', 'secret')
    expect(testKeys).toThrow('Test Mode')
    const signature = createHmac('sha256', 'webhook-secret').update('raw body').digest('hex')
    expect(validSignature('raw body', signature, 'webhook-secret')).toBe(true)
    expect(validSignature('changed body', signature, 'webhook-secret')).toBe(false)
    expect(validSignature('raw body', 'bad', 'webhook-secret')).toBe(false)
  })

  it('refuses a plan ID with the wrong period or amount', async () => {
    vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_test_abc')
    vi.stubEnv('RAZORPAY_KEY_SECRET', 'secret')
    vi.stubEnv('RAZORPAY_PLAN_BASIC', 'plan_basic')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ period: 'monthly', interval: 1, item: { amount: 999, currency: 'INR' } }) }))
    await expect(verifiedPlan({ type: 'plan', code: 'basic' })).rejects.toThrow('does not match')
  })
})
