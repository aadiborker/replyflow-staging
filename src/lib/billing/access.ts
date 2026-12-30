import { entitlementsAt, type AddonState, type SubscriptionState } from './entitlements'

export type PaidFeature = 'automations' | 'visualFlows' | 'aiAgent'

export function featureForApiMutation(path: string, method: string): PaidFeature | null {
  if (method === 'GET' || path.endsWith('/cron')) return null
  if (path === '/api/flows' || path.startsWith('/api/flows/')) return 'visualFlows'
  if (path === '/api/automations' || path.startsWith('/api/automations/')) return 'automations'
  if (path.startsWith('/api/ai/')) return 'aiAgent'
  return null
}

export function canUsePaidFeature(feature: PaidFeature, subscription: SubscriptionState | null, addons: AddonState[], now = new Date()): boolean {
  const access = entitlementsAt(subscription, addons, now)
  if (feature === 'automations') return access.active && subscription?.plan !== 'basic'
  if (feature === 'visualFlows') return access.visualFlows > 0
  return access.aiAgent
}
