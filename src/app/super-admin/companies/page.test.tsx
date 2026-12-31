import { expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

const mocks = vi.hoisted(() => ({ requireSuperAdmin: vi.fn() }))
vi.mock('@/lib/billing/admin-access', () => ({ requireSuperAdmin: mocks.requireSuperAdmin }))

import CompaniesPage from './page'

it('shows company identity and owner in the directory', async () => {
  class Query {
    constructor(private table: string) {}
    select() { return this }
    order() { return this }
    limit() { return this }
    in() { return this }
    then(resolve: (result: object) => void) {
      const data = this.table === 'accounts' ? [{ id: 'account-1', name: 'Acme Foods', owner_user_id: 'owner-1', created_at: '2027-01-01T00:00:00Z' }]
        : this.table === 'profiles' ? [{ account_id: 'account-1', user_id: 'owner-1', full_name: 'Maya Shah', email: 'maya@example.com' }]
        : this.table === 'account_subscriptions' ? [{ account_id: 'account-1', plan: 'pro', status: 'active', paid_until: '2027-02-01T00:00:00Z' }]
        : [{ account_id: 'account-1', status: 'connected' }]
      return Promise.resolve({ data, error: null }).then(resolve)
    }
  }
  mocks.requireSuperAdmin.mockResolvedValue({ from: (table: string) => new Query(table) })
  const html = renderToStaticMarkup(await CompaniesPage())
  expect(html).toContain('Acme Foods')
  expect(html).toContain('Maya Shah')
  expect(html).toContain('maya@example.com')
  expect(html).toContain('/super-admin/companies/account-1')
})
