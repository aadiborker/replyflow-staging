export type WorkspaceStatus = 'Active' | 'Expiring' | 'Past due' | 'Cancelled' | 'Expired' | 'No plan'

export function workspaceStatus(subscription: { status: string; paid_until: string | null } | null, now = Date.now()): WorkspaceStatus {
  if (!subscription) return 'No plan'
  if (subscription.status === 'expired') return 'Expired'
  const paidUntil = subscription.paid_until ? new Date(subscription.paid_until).getTime() : 0
  if (paidUntil <= now) return 'Expired'
  if (subscription.status === 'past_due') return 'Past due'
  if (subscription.status === 'cancelled') return 'Cancelled'
  if (paidUntil <= now + 7 * 86400_000) return 'Expiring'
  return 'Active'
}
