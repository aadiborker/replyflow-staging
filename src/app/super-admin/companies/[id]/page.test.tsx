import { expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

const mocks = vi.hoisted(() => ({ requireSuperAdmin: vi.fn(), notFound: vi.fn(() => { throw new Error('not found') }) }))
vi.mock('@/lib/billing/admin-access', () => ({ requireSuperAdmin: mocks.requireSuperAdmin }))
vi.mock('next/navigation', () => ({ notFound: mocks.notFound }))

import CompanyPage from './page'

it('shows one company without switching into its customer account', async () => {
  class Query {
    constructor(private table: string) {}
    select() { return this }
    eq() { return this }
    order() { return this }
    limit() { return this }
    maybeSingle() {
      const data = this.table === 'accounts' ? { id: '11111111-1111-1111-1111-111111111111', name: 'Acme Foods', owner_user_id: 'owner-1', created_at: '2027-01-01T00:00:00Z' }
        : this.table === 'account_subscriptions' ? { plan: 'pro', status: 'active', billing_interval: 'monthly', paid_until: '2027-02-01T00:00:00Z' }
        : null
      return Promise.resolve({ data, error: null })
    }
    then(resolve: (result: object) => void) {
      const data = this.table === 'profiles' ? [{ user_id: 'owner-1', full_name: 'Maya Shah', email: 'maya@example.com', account_role: 'owner' }] : []
      return Promise.resolve({ data, error: null }).then(resolve)
    }
  }
  mocks.requireSuperAdmin.mockResolvedValue({ from: (table: string) => new Query(table) })
  const html = renderToStaticMarkup(await CompanyPage({ params: Promise.resolve({ id: '11111111-1111-1111-1111-111111111111' }) }))
  expect(html).toContain('Acme Foods')
  expect(html).toContain('Maya Shah')
  expect(html).toContain('maya@example.com')
  expect(html).toContain('Subscription')
})
