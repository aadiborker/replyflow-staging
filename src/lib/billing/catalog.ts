export const PLANS = {
  basic: { monthlyPaise: 150_000, seats: 3, numbers: 1, tags: 10 },
  pro: { monthlyPaise: 350_000, seats: 5, numbers: 1, tags: 100 },
  premium: { monthlyPaise: 900_000, seats: 9, numbers: 1, tags: 250 },
} as const

export type Plan = keyof typeof PLANS

export const ADDONS = {
  visual_flows: { monthlyPaise: 250_000, eligiblePlans: ['pro', 'premium'], activeFlowLimit: 5 },
  ai_agent: { monthlyPaise: 135_000, eligiblePlans: ['pro', 'premium'] },
  extra_agent: { monthlyPaise: 75_000, eligiblePlans: ['basic', 'pro', 'premium'] },
} as const

export type Addon = keyof typeof ADDONS

export function yearlyPricePaise(plan: Plan): number {
  return PLANS[plan].monthlyPaise * 12 * 95 / 100
}
