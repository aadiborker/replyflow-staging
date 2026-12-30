import { afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ requireRole: vi.fn(), billingAdmin: vi.fn() }))
vi.mock('@/lib/auth/account', () => ({ requireRole: mocks.requireRole, toErrorResponse: () => Response.json({ error: 'Internal server error' }, { status: 500 }) }))
vi.mock('@/lib/billing/server', () => ({ billingAdmin: mocks.billingAdmin }))
import { GET } from './route'

afterEach(() => vi.useRealTimers())

describe('plan upgrade quote', () => {
  it('returns the prorated amount without creating an order', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-30T00:00:00Z'))
    mocks.requireRole.mockResolvedValue({ accountId: 'account-1' })
    const from = vi.fn().mockReturnValue({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { plan: 'basic', status: 'active', paid_until: '2027-01-30T00:00:00Z' }, error: null }) }) }) })
    mocks.billingAdmin.mockReturnValue({ from })
    const response = await GET(new Request('https://staging.test/api/billing/checkout/quote?plan=pro'))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ amount: 200000, fromPlan: 'basic', paidUntil: '2027-01-30T00:00:00Z' })
    expect(from).toHaveBeenCalledTimes(1)
    expect((await GET(new Request('https://staging.test/api/billing/checkout/quote?plan=basic'))).status).toBe(409)
  })
})
