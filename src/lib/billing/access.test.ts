import { describe, expect, it } from 'vitest'
import { canUsePaidFeature, featureForApiMutation } from './access'

const now = new Date('2027-01-15T00:00:00Z')
const subscription = { plan: 'pro' as const, status: 'active' as const, paid_until: '2027-02-01T00:00:00Z' }
const addons = [{ addon: 'visual_flows' as const, quantity: 1, paid_until: '2027-02-01T00:00:00Z' }]

describe('paid feature access', () => {
  it('gates mutating advanced APIs without blocking reads or background jobs', () => {
    expect(featureForApiMutation('/api/flows/123/activate', 'POST')).toBe('visualFlows')
    expect(featureForApiMutation('/api/automations', 'POST')).toBe('automations')
    expect(featureForApiMutation('/api/automations/engine', 'POST')).toBe('automations')
    expect(featureForApiMutation('/api/ai/config', 'POST')).toBe('aiAgent')
    expect(featureForApiMutation('/api/flows', 'GET')).toBeNull()
    expect(featureForApiMutation('/api/flows/cron', 'GET')).toBeNull()
  })
  it('locks add-ons after either paid period ends', () => {
    expect(canUsePaidFeature('visualFlows', subscription, addons, now)).toBe(true)
    expect(canUsePaidFeature('visualFlows', { ...subscription, paid_until: '2027-01-01T00:00:00Z' }, addons, now)).toBe(false)
    expect(canUsePaidFeature('visualFlows', subscription, [{ ...addons[0], paid_until: '2027-01-01T00:00:00Z' }], now)).toBe(false)
    expect(canUsePaidFeature('automations', { ...subscription, plan: 'basic' }, [], now)).toBe(false)
  })
})
