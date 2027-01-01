type Checkout = { id: string; account_id: string; item_code: string; state: string; amount_paise: number | null; created_at: string }
type Audit = { id: string; account_id: string | null; action: string; created_at: string }

export function billingHistory(checkouts: Checkout[], audits: Audit[], limit: number) {
  return [
    ...checkouts.map(row => ({
      id: `checkout:${row.id}`,
      account_id: row.account_id,
      title: `${row.item_code.replaceAll('_', ' ')} checkout`,
      detail: `${row.state === 'ready' ? 'Ready to pay' : row.state.charAt(0).toUpperCase() + row.state.slice(1)} · ${row.amount_paise == null ? 'Amount unavailable' : `₹${(row.amount_paise / 100).toLocaleString('en-IN')}`}`,
      created_at: row.created_at,
      timeLabel: 'Checkout created',
    })),
    ...audits.map(row => ({
      id: `audit:${row.id}`,
      account_id: row.account_id,
      title: row.action.replaceAll('_', ' '),
      detail: 'Billing change',
      created_at: row.created_at,
      timeLabel: 'Recorded',
    })),
  ].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit)
}
