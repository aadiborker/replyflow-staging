'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { LockKeyhole } from 'lucide-react'

type Feature = 'automations' | 'visualFlows' | 'aiAgent'
type Entitlements = { active: boolean; visualFlows: number; aiAgent: boolean }

const descriptions: Record<Feature, { title: string; requirement: string }> = {
  automations: { title: 'Automations', requirement: 'an active Pro or Premium plan' },
  visualFlows: { title: 'Visual Flows', requirement: 'an active Pro or Premium plan with the Visual Flow add-on' },
  aiAgent: { title: 'AI Agent', requirement: 'an active Pro or Premium plan with the AI Agent add-on' },
}

export function PlanGate({ feature, children }: { feature: Feature; children: React.ReactNode }) {
  const [allowed, setAllowed] = useState<boolean | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let mounted = true
    void fetch('/api/billing/summary').then(async response => {
      if (!response.ok) throw new Error('Could not verify your subscription')
      return response.json() as Promise<{ subscription: { plan: string } | null; entitlements: Entitlements }>
    }).then(({ subscription, entitlements }) => {
      if (!mounted) return
      setAllowed(feature === 'automations'
        ? entitlements.active && subscription?.plan !== 'basic'
        : feature === 'visualFlows' ? entitlements.visualFlows > 0 : entitlements.aiAgent)
    }).catch(e => { if (mounted) setError(e.message) })
    return () => { mounted = false }
  }, [feature])

  if (error) return <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 text-red-800">{error}. Refresh the page to retry.</p>
  if (allowed === null) return <p className="p-6 text-sm text-muted-foreground">Checking your plan…</p>
  if (allowed) return <>{children}</>
  const item = descriptions[feature]
  return <div className="mx-auto mt-12 max-w-xl rounded-2xl border bg-card p-8 text-center shadow-sm"><LockKeyhole className="mx-auto h-10 w-10 text-muted-foreground" /><h1 className="mt-4 text-2xl font-semibold">{item.title} is locked</h1><p className="mt-3 text-muted-foreground">This feature requires {item.requirement}. Your existing data is safe.</p><Link href="/billing" className="mt-6 inline-flex rounded-lg bg-primary px-4 py-2 font-medium text-primary-foreground">View plans and add-ons</Link></div>
}
