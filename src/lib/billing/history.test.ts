import { describe, expect, it } from 'vitest'
import { billingHistory } from './history'

describe('billingHistory', () => {
  it('combines paid checkouts and audit changes in time order', () => {
    const rows = billingHistory(
      [{ id: 'payment', account_id: 'company', item_code: 'extra_agent', state: 'paid', amount_paise: 75000, created_at: '2026-12-30T10:00:00Z' }],
      [{ id: 'cancel', account_id: 'company', action: 'plan_cancel_at_period_end', created_at: '2026-12-30T11:00:00Z' }],
      2,
    )
    expect(rows.map(row => row.id)).toEqual(['audit:cancel', 'checkout:payment'])
    expect(rows[1]).toMatchObject({ title: 'extra agent checkout', detail: 'Paid · ₹750', timeLabel: 'Checkout created' })
    expect(billingHistory([], [], 50)).toEqual([])
  })
})
