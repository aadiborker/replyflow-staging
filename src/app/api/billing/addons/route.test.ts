import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ requireRole: vi.fn(), billingAdmin: vi.fn() }))
vi.mock('@/lib/auth/account', () => ({ requireRole: mocks.requireRole, toErrorResponse: (error: Error) => new Response(error.message, { status: 500 }) }))
vi.mock('@/lib/billing/server', () => ({ billingAdmin: mocks.billingAdmin }))

import { PATCH } from './route'

describe('add-on cancellation', () => {
  beforeEach(() => { mocks.requireRole.mockReset(); mocks.billingAdmin.mockReset(); mocks.requireRole.mockResolvedValue({ accountId: 'own-account', userId: 'owner' }) })

  it('rejects unknown add-ons before writing', async () => {
    const response = await PATCH(new Request('https://example.test/api/billing/addons', { method: 'PATCH', body: JSON.stringify({ addon: 'other' }) }))
    expect(response.status).toBe(400)
    expect(mocks.billingAdmin).not.toHaveBeenCalled()
  })

  it('scopes cancellation to the caller account and records it', async () => {
    const update = vi.fn().mockReturnThis()
    const eq = vi.fn().mockReturnThis()
    const select = vi.fn().mockReturnThis()
    const maybeSingle = vi.fn().mockResolvedValue({ data: { addon: 'visual_flows', cancel_at_period_end: true, paid_until: '2027-02-01' }, error: null })
    const insert = vi.fn().mockResolvedValue({ error: null })
    mocks.billingAdmin.mockReturnValue({ from: vi.fn((name: string) => name === 'account_addons' ? { update, eq, select, maybeSingle } : { insert }) })
    const response = await PATCH(new Request('https://example.test/api/billing/addons', { method: 'PATCH', body: JSON.stringify({ addon: 'visual_flows' }) }))
    expect(response.status).toBe(200)
    expect(eq).toHaveBeenCalledWith('account_id', 'own-account')
    expect(eq).toHaveBeenCalledWith('addon', 'visual_flows')
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ account_id: 'own-account', action: 'addon_cancel_at_period_end' }))
  })
})
