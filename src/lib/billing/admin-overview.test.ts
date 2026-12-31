import { describe, expect, it } from 'vitest'
import { workspaceStatus } from './admin-overview'

describe('operator workspace status', () => {
  const now = new Date('2027-01-01T00:00:00Z').getTime()

  it('uses the paid-through date before a stored active flag', () => {
    expect(workspaceStatus({ status: 'active', paid_until: '2026-12-31T00:00:00Z' }, now)).toBe('Expired')
    expect(workspaceStatus({ status: 'active', paid_until: '2027-01-05T00:00:00Z' }, now)).toBe('Expiring')
    expect(workspaceStatus({ status: 'active', paid_until: '2027-02-01T00:00:00Z' }, now)).toBe('Active')
    expect(workspaceStatus({ status: 'expired', paid_until: '2027-02-01T00:00:00Z' }, now)).toBe('Expired')
  })

  it('keeps payment and cancellation states visible while access remains paid', () => {
    expect(workspaceStatus({ status: 'past_due', paid_until: '2027-02-01T00:00:00Z' }, now)).toBe('Past due')
    expect(workspaceStatus({ status: 'cancelled', paid_until: '2027-02-01T00:00:00Z' }, now)).toBe('Cancelled')
    expect(workspaceStatus(null, now)).toBe('No plan')
  })
})
