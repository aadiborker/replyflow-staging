import { describe, expect, it } from 'vitest'
import { paymentReminder } from './reminder'

describe('in-app payment reminder', () => {
  const now = new Date('2026-01-01T00:00:00Z')
  it('starts seven days before expiry and stays due after expiry', () => {
    const base = { plan: 'basic' as const, status: 'active' as const, paid_until: '2026-01-09T00:00:00Z' }
    expect(paymentReminder(base, [], now)).toBeNull()
    expect(paymentReminder({ ...base, paid_until: '2026-01-08T00:00:00Z' }, [], now)?.label).toBe('basic plan')
    expect(paymentReminder({ ...base, paid_until: '2025-12-31T00:00:00Z' }, [], now)?.label).toBe('basic plan')
  })
})
