import { ADDONS, PLANS, type Addon, type Plan } from './catalog'

export interface SubscriptionState {
  plan: Plan
  status: 'active' | 'past_due' | 'cancelled' | 'expired'
  paid_until: string | null
}

export interface AddonState {
  addon: Addon
  quantity: number
  paid_until: string
}

export function entitlementsAt(subscription: SubscriptionState | null, addons: AddonState[], now = new Date()) {
  const paid = !!subscription?.paid_until &&
    (subscription.status === 'active' || subscription.status === 'past_due' || subscription.status === 'cancelled') &&
    new Date(subscription.paid_until).getTime() > now.getTime()
  if (!paid || !subscription) return { active: false, seats: 0, numbers: 0, tags: 0, visualFlows: 0, aiAgent: false }

  const plan = PLANS[subscription.plan]
  let seats = plan.seats
  let visualFlows = 0
  let aiAgent = false
  for (const row of addons) {
    if (new Date(row.paid_until).getTime() <= now.getTime()) continue
    if (!(ADDONS[row.addon].eligiblePlans as readonly Plan[]).includes(subscription.plan)) continue
    if (row.addon === 'extra_agent') seats += row.quantity
    if (row.addon === 'visual_flows') visualFlows = ADDONS.visual_flows.activeFlowLimit
    if (row.addon === 'ai_agent') aiAgent = true
  }
  return { active: true, seats, numbers: plan.numbers, tags: plan.tags, visualFlows, aiAgent }
}
