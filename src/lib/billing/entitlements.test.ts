import { describe, expect, it } from 'vitest'
import { entitlementsAt } from './entitlements'
import { yearlyPricePaise } from './catalog'

const now = new Date('2027-01-15T00:00:00Z')
const subscription = { plan: 'pro' as const, status: 'active' as const, paid_until: '2027-02-01T00:00:00Z' }
const addons = [
  { addon: 'extra_agent' as const, quantity: 2, paid_until: '2027-02-01T00:00:00Z' },
  { addon: 'visual_flows' as const, quantity: 1, paid_until: '2027-02-01T00:00:00Z' },
]

describe('billing entitlements', () => {
  it('applies paid add-ons to an active plan', () => {
    expect(entitlementsAt(subscription, addons, now)).toMatchObject({ active: true, seats: 7, tags: 100, visualFlows: 5 })
  })

  it('locks add-ons when the base paid period ends', () => {
    expect(entitlementsAt({ ...subscription, paid_until: '2027-01-14T00:00:00Z' }, addons, now))
      .toMatchObject({ active: false, seats: 0, visualFlows: 0 })
  })

  it('keeps cancelled subscriptions active until their paid period ends', () => {
    expect(entitlementsAt({ ...subscription, status: 'cancelled' }, addons, now).visualFlows).toBe(5)
  })

  it('uses 5% off for yearly prices', () => {
    expect(yearlyPricePaise('basic')).toBe(1_710_000)
    expect(yearlyPricePaise('pro')).toBe(3_990_000)
    expect(yearlyPricePaise('premium')).toBe(10_260_000)
  })
})
