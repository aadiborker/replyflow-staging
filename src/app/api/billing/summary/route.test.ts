import { describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ getCurrentAccount: vi.fn(), billingAdmin: vi.fn() }))
vi.mock('@/lib/auth/account', () => ({ getCurrentAccount: mocks.getCurrentAccount, toErrorResponse: () => Response.json({ error: 'Internal server error' }, { status: 500 }) }))
vi.mock('@/lib/billing/server', () => ({ billingAdmin: mocks.billingAdmin }))
import { GET } from './route'

describe('billing summary setup errors', () => {
  it('shows a safe migration instruction when the billing table is missing', async () => {
    mocks.getCurrentAccount.mockResolvedValue({ accountId: 'account-1' })
    const query = { eq: () => query, maybeSingle: async () => ({ data: null, error: { code: 'PGRST205', message: 'table missing' } }) }
    const pending = { eq: () => pending, then: (resolve: (value: object) => void) => resolve({ count: 0, error: null }) }
    mocks.billingAdmin.mockReturnValue({ from: (name: string) => ({ select: () => name === 'account_subscriptions' ? query : name === 'billing_checkout_intents' ? pending : { eq: async () => ({ data: [], error: null }) } }) })
    const response = await GET()
    expect(response.status).toBe(503)
    expect((await response.json()).error).toContain('migrations 101, 103, and 104')
  })
})
