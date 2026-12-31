import { describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ createClient: vi.fn(), billingAdmin: vi.fn(), redirect: vi.fn(() => { throw new Error('redirected') }) }))
vi.mock('@/lib/supabase/server', () => ({ createClient: mocks.createClient }))
vi.mock('@/lib/billing/server', () => ({ billingAdmin: mocks.billingAdmin }))
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }))

import { signInSuperAdmin } from './actions'

const credentials = () => {
  const form = new FormData()
  form.set('email', 'admin@example.com')
  form.set('password', 'test-password')
  return form
}

describe('Super Admin sign in', () => {
  it('does not keep a customer session after a valid password', async () => {
    const signOut = vi.fn().mockResolvedValue({ error: null })
    mocks.createClient.mockResolvedValue({ auth: { signInWithPassword: vi.fn().mockResolvedValue({ data: { user: { id: 'customer' } }, error: null }), signOut } })
    mocks.billingAdmin.mockReturnValue({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) })
    expect(await signInSuperAdmin({ error: null }, credentials())).toEqual({ error: 'This account does not have Super Admin access.' })
    expect(signOut).toHaveBeenCalledOnce()
  })

  it('opens the dashboard for an authorized staff account', async () => {
    mocks.createClient.mockResolvedValue({ auth: { signInWithPassword: vi.fn().mockResolvedValue({ data: { user: { id: 'staff' } }, error: null }) } })
    mocks.billingAdmin.mockReturnValue({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { user_id: 'staff' }, error: null }) }) }) }) })
    await expect(signInSuperAdmin({ error: null }, credentials())).rejects.toThrow('redirected')
    expect(mocks.redirect).toHaveBeenCalledWith('/super-admin')
  })
})
