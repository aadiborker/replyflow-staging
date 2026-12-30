'use client'

import { useEffect, useState } from 'react'
import { ArrowUpRight, Check, ChevronRight, CreditCard, Sparkles, Wallet } from 'lucide-react'
import { useAuth } from '@/hooks/use-auth'
import { ADDONS, PLANS, type Addon, type Plan } from '@/lib/billing/catalog'
import { entitlementsAt, type AddonState, type SubscriptionState } from '@/lib/billing/entitlements'

type CheckoutResponse = { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }
declare global {
  interface Window { Razorpay?: new (options: { key: string; order_id: string; amount: number; currency: string; name: string; description: string; handler: (result: CheckoutResponse) => void; modal: { ondismiss: () => void } }) => { open: () => void } }
}

type BillingData = {
  subscription: SubscriptionState | null
  addons: AddonState[]
  pendingCheckout: boolean
  checkoutConfigured: boolean
}

const planNames: Record<Plan, string> = { basic: 'Basic', pro: 'Pro', premium: 'Premium' }
const planOrder = Object.keys(PLANS) as Plan[]
const addonNames: Record<Addon, string> = { visual_flows: 'Visual Flow builder', ai_agent: 'AI Agent', extra_agent: 'Extra agent' }
const money = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN')}`

export default function BillingPage() {
  const { canEditSettings } = useAuth()
  const [data, setData] = useState<BillingData | null>(null)
  const [error, setError] = useState('')
  const [checkingOut, setCheckingOut] = useState<string | null>(null)
  const [checkingPayment, setCheckingPayment] = useState(false)
  const [notice, setNotice] = useState('')
  const [showUpgrades, setShowUpgrades] = useState(false)

  async function load() {
    const response = await fetch('/api/billing/summary')
    const body = await response.json()
    if (!response.ok) throw new Error(body.error || 'Could not load billing')
    setData(body)
  }

  useEffect(() => { void load().catch(e => setError(e.message)) }, [])

  const subscription = data?.subscription ?? null
  const addons = data?.addons ?? []
  const entitlements = entitlementsAt(subscription, addons)
  const plan = subscription?.plan ?? null
  const checkoutUnavailable = !data ? 'Billing is still loading.'
    : !data.checkoutConfigured ? 'Staging Razorpay keys or webhook secret are missing. Save all three in Vercel and redeploy.'
      : !canEditSettings ? 'Only a workspace owner or admin can make a payment.'
          : null

  function planCheckoutReason(code: Plan) {
    if (checkoutUnavailable) return checkoutUnavailable
    if (checkingOut) return 'Another Checkout is opening.'
    if (entitlements.active && plan !== code) return 'You can change plans after the current paid period ends.'
    if (entitlements.active && new Date(subscription!.paid_until!).getTime() > Date.now() + 7 * 86400_000) return 'Renewal opens seven days before expiry.'
    return null
  }

  async function buy(type: 'plan' | 'addon', code: Plan | Addon) {
    setCheckingOut(code)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/billing/checkout', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, code }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'Could not start Checkout')
      if (!window.Razorpay) await new Promise<void>((resolve, reject) => {
        const script = document.createElement('script')
        script.src = 'https://checkout.razorpay.com/v1/checkout.js'
        script.onload = () => resolve()
        script.onerror = () => reject(new Error('Could not load Razorpay Checkout'))
        document.head.appendChild(script)
      })
      if (!window.Razorpay) throw new Error('Razorpay Checkout is unavailable')
      new window.Razorpay({
        key: body.keyId, order_id: body.orderId, amount: body.amount, currency: 'INR', name: 'ReplyFlow staging',
        description: `${code.replaceAll('_', ' ')} · monthly Test Mode`,
        handler: result => { void (async () => {
          try {
            const verification = await fetch('/api/billing/checkout/verify', {
              method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(result),
            })
            const verified = await verification.json()
            if (!verification.ok) throw new Error(verified.error || 'Payment verification failed')
            setNotice(verified.message)
            await load()
          } catch (e) { setError(e instanceof Error ? e.message : 'Payment verification failed') }
          finally { setCheckingOut(null) }
        })() },
        modal: { ondismiss: () => setCheckingOut(null) },
      }).open()
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not start Checkout'); setCheckingOut(null) }
  }

  async function checkPayment() {
    setCheckingPayment(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/billing/checkout/reconcile', { method: 'POST' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'Could not check payment')
      await load()
      setNotice(body.applied ? 'Captured payment confirmed. Your plan has been updated.' : 'No captured payment found yet. Check Razorpay payment and webhook status.')
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not check payment') }
    finally { setCheckingPayment(false) }
  }

  const features = [
    { name: 'Shared inbox, contacts, templates and broadcasts', available: entitlements.active, tier: 'basic' },
    { name: 'Scheduled broadcasts and automations', available: entitlements.active && plan !== 'basic', tier: 'pro' },
    { name: 'Advanced broadcast reports and store integrations', available: entitlements.active && plan !== 'basic', tier: 'pro' },
    { name: 'Visual Flow builder', available: entitlements.visualFlows > 0, tier: 'addon' },
    { name: 'AI Agent', available: entitlements.aiAgent, tier: 'addon' },
    { name: 'Project APIs and priority support', available: entitlements.active && plan === 'premium', tier: 'premium' },
  ]
  const nextPlan: Plan | null = !entitlements.active ? 'basic' : plan === 'basic' ? 'pro' : plan === 'pro' ? 'premium' : null
  const currentFeatures = features.filter(feature => feature.available)
  const nextFeatures = features.filter(feature => feature.tier === nextPlan && !feature.available)
  const higherPlans = planOrder.filter(code => planOrder.indexOf(code) > (entitlements.active && plan ? planOrder.indexOf(plan) : -1))

  return <div className="mx-auto max-w-6xl space-y-6 pb-10">
    <header className="flex flex-wrap items-end justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-[0.2em] text-emerald-700">Workspace billing</p><h1 className="mt-2 text-3xl font-semibold tracking-tight">Your plan</h1><p className="mt-1 text-sm text-muted-foreground">Your current access, next step, and monthly payments.</p></div><span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-900">Razorpay Test Mode · no real charges</span></header>
    {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="rounded-xl bg-green-50 p-4 text-sm text-green-800">{notice}</p>}
    <section className="overflow-hidden rounded-3xl bg-slate-950 text-white shadow-sm"><div className="grid gap-8 p-6 sm:p-8 lg:grid-cols-[1.5fr_1fr]"><div><span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium text-emerald-200"><Sparkles className="h-3.5 w-3.5" />Actual account</span><p className="mt-6 text-sm text-slate-300">Current monthly plan</p><div className="mt-1 flex flex-wrap items-baseline gap-3"><h2 className="text-4xl font-semibold">{!data ? 'Loading…' : entitlements.active && plan ? planNames[plan] : 'No paid plan'}</h2>{entitlements.active && plan && <span className="text-xl text-slate-300">{money(PLANS[plan].monthlyPaise)} / month</span>}</div><p className="mt-3 text-sm text-slate-300">{entitlements.active ? `Access through ${new Date(subscription!.paid_until!).toLocaleDateString('en-IN')}. Renew with a fresh Checkout each month.` : 'Choose a plan to unlock ReplyFlow.'}</p><div className="mt-7 flex flex-wrap gap-3">{higherPlans.length > 0 && <button type="button" aria-expanded={showUpgrades} aria-controls="upgrade-options" onClick={() => setShowUpgrades(value => !value)} className="inline-flex items-center gap-2 rounded-xl bg-emerald-400 px-5 py-3 text-sm font-semibold text-slate-950 transition hover:bg-emerald-300">{entitlements.active ? 'Upgrade plan' : 'Choose a plan'}<ArrowUpRight className="h-4 w-4" /></button>}{entitlements.active && plan && <button type="button" disabled={!!planCheckoutReason(plan)} onClick={() => void buy('plan', plan)} className="rounded-xl border border-white/30 px-5 py-3 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50">{checkingOut === plan ? 'Opening…' : 'Renew plan'}</button>}</div>{entitlements.active && plan && planCheckoutReason(plan) && <p className="mt-3 text-xs text-slate-300">{planCheckoutReason(plan)}</p>}</div><div className="grid grid-cols-2 gap-3 self-end"><div className="rounded-2xl border border-white/10 bg-white/5 p-4"><p className="text-xs text-slate-300">Team seats</p><p className="mt-2 text-2xl font-semibold">{entitlements.seats}</p></div><div className="rounded-2xl border border-white/10 bg-white/5 p-4"><p className="text-xs text-slate-300">Tags</p><p className="mt-2 text-2xl font-semibold">{entitlements.tags}</p></div><div className="col-span-2 rounded-2xl border border-white/10 bg-white/5 p-4"><p className="text-xs text-slate-300">WhatsApp numbers</p><p className="mt-2 text-2xl font-semibold">{entitlements.numbers}</p></div></div></div></section>
    {showUpgrades && <section id="upgrade-options" className="rounded-3xl border border-emerald-200 bg-emerald-50/60 p-5 sm:p-6"><div className="flex items-center justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-widest text-emerald-700">Monthly plans</p><h2 className="mt-1 text-xl font-semibold">{entitlements.active ? 'Choose your next plan' : 'Start with a plan'}</h2></div><button type="button" onClick={() => setShowUpgrades(false)} className="text-sm font-medium text-emerald-900 underline underline-offset-4">Close</button></div><div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">{higherPlans.map(code => { const reason = planCheckoutReason(code); const planFeatures = features.filter(feature => feature.tier !== 'addon' && planOrder.indexOf(feature.tier as Plan) <= planOrder.indexOf(code) && planOrder.indexOf(feature.tier as Plan) > (entitlements.active && plan ? planOrder.indexOf(plan) : -1)); return <div key={code} className="flex flex-col rounded-2xl border bg-white p-5 shadow-sm"><p className="text-lg font-semibold">{planNames[code]}</p><p className="mt-1 text-2xl font-semibold">{money(PLANS[code].monthlyPaise)}<span className="text-sm font-normal text-muted-foreground"> / month</span></p><p className="mt-4 text-sm font-medium">{PLANS[code].seats} seats · {PLANS[code].tags} tags · {PLANS[code].numbers} WhatsApp number</p><ul className="mt-4 flex-1 space-y-2 text-sm text-slate-600">{planFeatures.map(feature => <li key={feature.name} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{feature.name}</li>)}</ul><button type="button" disabled={!!reason} onClick={() => void buy('plan', code)} className="mt-6 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500">{checkingOut === code ? 'Opening…' : `Select ${planNames[code]}`}</button>{reason && <p className="mt-2 text-xs text-muted-foreground">{reason}</p>}</div> })}</div></section>}
    <section className="grid gap-4 lg:grid-cols-[1.15fr_0.85fr]" aria-label="Plan features"><div className="rounded-3xl border bg-card p-6"><div className="flex items-center gap-2"><span className="rounded-lg bg-emerald-100 p-2 text-emerald-700"><Check className="h-4 w-4" /></span><h2 className="text-lg font-semibold">Included in your account</h2></div><p className="mt-2 text-sm text-muted-foreground">Features you can use right now.</p><ul className="mt-5 space-y-3">{currentFeatures.map(feature => <li key={feature.name} className="flex gap-3 text-sm"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{feature.name}</li>)}{currentFeatures.length === 0 && <li className="text-sm text-muted-foreground">No paid features until a plan is active.</li>}</ul></div><div className="rounded-3xl border bg-slate-50 p-6"><div className="flex items-center gap-2"><span className="rounded-lg bg-slate-200 p-2 text-slate-700"><ArrowUpRight className="h-4 w-4" /></span><h2 className="text-lg font-semibold">{nextPlan ? `Next up: ${planNames[nextPlan]}` : 'All tiers unlocked'}</h2></div>{nextPlan ? <><p className="mt-2 text-sm text-muted-foreground">What the next base plan includes.</p><div className="mt-5 grid grid-cols-2 gap-3 text-sm"><div className="rounded-xl bg-white p-3"><strong className="block text-xl">{PLANS[nextPlan].seats}</strong>base-plan seats</div><div className="rounded-xl bg-white p-3"><strong className="block text-xl">{PLANS[nextPlan].tags}</strong>base-plan tags</div></div><ul className="mt-4 space-y-3">{nextFeatures.map(feature => <li key={feature.name} className="flex gap-3 text-sm"><ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{feature.name}</li>)}</ul></> : <p className="mt-3 text-sm text-muted-foreground">You have the highest base plan. Add-ons are listed below.</p>}</div></section>
    {data?.checkoutConfigured && (data.pendingCheckout || !entitlements.active) && <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-5 text-sm"><div className="flex items-center gap-3"><CreditCard className="h-5 w-5 text-slate-500" /><p>Already completed a test payment? Confirm it here.</p></div><button type="button" disabled={checkingPayment || !canEditSettings} onClick={() => void checkPayment()} className="rounded-xl border px-4 py-2 font-medium disabled:opacity-50">{checkingPayment ? 'Checking…' : 'Check payment status'}</button></div>}
    <section className="rounded-3xl border bg-card p-6"><h2 className="text-lg font-semibold">Monthly add-ons</h2><p className="mt-1 text-sm text-muted-foreground">Paid separately each month. Access ends with the add-on or base plan period.</p><div className="mt-5 divide-y">{(Object.keys(ADDONS) as Addon[]).map(addon => { const row = addons.find(item => item.addon === addon); const canRenew = !row || new Date(row.paid_until).getTime() <= Date.now() + 7 * 86400_000; return <div key={addon} className="flex flex-wrap items-center justify-between gap-3 py-4 first:pt-0 last:pb-0"><div><p className="font-medium">{addonNames[addon]} <span className="ml-2 text-sm font-normal text-muted-foreground">{money(ADDONS[addon].monthlyPaise)} / month</span></p><p className="mt-1 text-xs text-muted-foreground">{row ? `Paid through ${new Date(row.paid_until).toLocaleDateString('en-IN')}` : 'Not active'}</p></div><button type="button" disabled={!data?.checkoutConfigured || !!checkingOut || !canEditSettings || !entitlements.active || !(ADDONS[addon].eligiblePlans as readonly string[]).includes(plan ?? '') || !canRenew} onClick={() => void buy('addon', addon)} className="rounded-xl border px-4 py-2 text-sm font-medium disabled:opacity-50">{checkingOut === addon ? 'Opening…' : row ? 'Renew' : 'Add to account'}</button></div> })}</div></section>
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-100 p-5 text-sm"><div className="flex items-center gap-3"><Wallet className="h-5 w-5 text-slate-500" /><p><span className="font-medium">Wallet</span><span className="ml-2 text-muted-foreground">Top-ups and WhatsApp deductions are coming later.</span></p></div><span className="text-xs font-medium text-slate-500">Not available yet</span></div>
    <p className="text-xs text-muted-foreground">Staging uses Razorpay Test Mode. No real charge is made. Each month requires a fresh payment; an in-app reminder appears seven days before expiry.</p>
  </div>
}
