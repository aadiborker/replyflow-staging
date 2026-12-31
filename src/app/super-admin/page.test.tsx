import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

const mocks = vi.hoisted(() => ({ createClient: vi.fn(), billingAdmin: vi.fn(), notFound: vi.fn(() => { throw new Error('not found') }), redirect: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: mocks.createClient }))
vi.mock('@/lib/billing/server', () => ({ billingAdmin: mocks.billingAdmin }))
vi.mock('next/navigation', () => ({ notFound: mocks.notFound, redirect: mocks.redirect }))

import SuperAdminPage from './page'

describe('super admin access', () => {
  it('sends signed-out visitors to the staff login', async () => {
    mocks.createClient.mockResolvedValue({ auth: { getUser: vi.fn().mockResolvedValue({ data: { user: null } }) } })
    mocks.redirect.mockImplementationOnce(() => { throw new Error('redirected') })
    await expect(SuperAdminPage()).rejects.toThrow('redirected')
    expect(mocks.redirect).toHaveBeenCalledWith('/super-admin/login')
  })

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

  it('shows operator data only after platform admin membership is confirmed', async () => {
    mocks.createClient.mockResolvedValue({ auth: { getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'staff-user' } } }) } })
    class Query {
      constructor(private table: string, private countOnly = false) {}
      select(_columns: string, options?: { count?: string }) { return new Query(this.table, !!options?.count) }
      eq() { return this }
      in() { return this }
      gt() { return this }
      order() { return this }
      limit() { return this }
      async maybeSingle() { return { data: { user_id: 'staff-user' }, error: null } }
      then(resolve: (result: object) => void) {
        const data = this.table === 'accounts' ? [{ id: 'account-1', name: 'Acme Foods', owner_user_id: 'owner-1', created_at: '2027-01-01T00:00:00Z' }]
          : this.table === 'profiles' ? [{ account_id: 'account-1', user_id: 'owner-1', full_name: 'Maya Shah', email: 'maya@example.com' }]
          : this.table === 'whatsapp_config' ? [{ account_id: 'account-1', status: 'connected', phone_number_id: 'phone-1' }]
          : this.table === 'account_subscriptions' ? [{ account_id: 'account-1', plan: 'basic', status: 'active', paid_until: '2027-02-01T00:00:00Z' }] : []
        return Promise.resolve(this.countOnly ? { count: 1, data: null, error: null } : { data, error: null }).then(resolve)
      }
    }
    mocks.billingAdmin.mockReturnValue({ from: (table: string) => new Query(table) })
    const html = renderToStaticMarkup(await SuperAdminPage())
    expect(html).toContain('Acme Foods')
    expect(html).toContain('Maya Shah')
    expect(html).toContain('maya@example.com')
    expect(html).toContain('Paid access now')
    expect(html).toContain('Recent Checkouts')
  })
})
