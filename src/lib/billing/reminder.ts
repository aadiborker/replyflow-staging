import type { AddonState, SubscriptionState } from './entitlements'

export function paymentReminder(subscription: SubscriptionState | null, addons: AddonState[], now = new Date()) {
  const due = [
    ...(subscription?.paid_until ? [{ label: `${subscription.plan} plan`, date: subscription.paid_until }] : []),
    ...addons.map(row => ({ label: row.addon.replaceAll('_', ' '), date: row.paid_until })),
  ].filter(item => new Date(item.date).getTime() <= now.getTime() + 7 * 86400_000)
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
  return due[0] ?? null
}
