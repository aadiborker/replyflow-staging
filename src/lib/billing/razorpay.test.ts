import { createHmac } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { price, testCheckoutConfigured, testKeys, upgradePrice, validSignature } from './razorpay'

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

  it('uses catalog prices without Razorpay plan IDs', () => {
    vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_test_abc')
    vi.stubEnv('RAZORPAY_KEY_SECRET', 'secret')
    vi.stubEnv('RAZORPAY_WEBHOOK_SECRET', 'webhook-secret')
    expect(testCheckoutConfigured()).toBe(true)
    expect(price({ type: 'plan', code: 'basic' })).toBe(150000)
    expect(price({ type: 'addon', code: 'extra_agent' })).toBe(75000)
  })

  it('prorates only the price difference and rejects an expired quote', () => {
    expect(upgradePrice('basic', 'pro', '2027-01-30T00:00:00Z', new Date('2026-12-30T00:00:00Z'))).toBe(200000)
    expect(upgradePrice('basic', 'pro', '2027-01-30T00:00:00Z', new Date('2027-01-14T12:00:00Z'))).toBe(103226)
    expect(() => upgradePrice('pro', 'basic', '2027-01-30T00:00:00Z', new Date('2026-12-30T00:00:00Z'))).toThrow()
    expect(() => upgradePrice('basic', 'pro', '2027-01-30T00:00:00Z', new Date('2027-01-30T00:00:00Z'))).toThrow()
  })
})
