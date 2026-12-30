import { describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ createClient: vi.fn(), billingAdmin: vi.fn(), notFound: vi.fn(() => { throw new Error('not found') }), redirect: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: mocks.createClient }))
vi.mock('@/lib/billing/server', () => ({ billingAdmin: mocks.billingAdmin }))
vi.mock('next/navigation', () => ({ notFound: mocks.notFound, redirect: mocks.redirect }))

import SuperAdminPage from './page'

describe('super admin access', () => {
  it('refuses a signed-in customer account owner without platform admin membership', async () => {
    mocks.createClient.mockResolvedValue({ auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'customer-owner' } } }) } })
    const maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null })
    const eq = vi.fn().mockReturnValue({ maybeSingle })
    const select = vi.fn().mockReturnValue({ eq })
    const from = vi.fn().mockReturnValue({ select })
    mocks.billingAdmin.mockReturnValue({ from })
    await expect(SuperAdminPage()).rejects.toThrow('not found')
    expect(from).toHaveBeenCalledTimes(1)
    expect(from).toHaveBeenCalledWith('platform_admins')
  })
})
