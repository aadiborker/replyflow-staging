'use client'

import { useEffect, useState } from 'react'
import { ArrowUpRight, Check, ChevronRight, CreditCard } from 'lucide-react'
import { useAuth } from '@/hooks/use-auth'
import { ADDONS, PLANS, type Addon, type Plan } from '@/lib/billing/catalog'
import { entitlementsAt, type AddonState, type SubscriptionState } from '@/lib/billing/entitlements'

type CheckoutResponse = { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }
declare global {
  interface Window { Razorpay?: new (options: { key: string; order_id: string; amount: number; currency: string; name: string; description: string; handler: (result: CheckoutResponse) => void; modal: { ondismiss: () => void } }) => { open: () => void; on: (event: 'payment.failed', handler: (result: { error?: { description?: string } }) => void) => void } }
}

type BillingData = {
  subscription: SubscriptionState | null
  addons: AddonState[]
  pendingCheckout: boolean
  pendingPurchases: { item_type: 'plan' | 'addon'; item_code: string }[]
  checkoutConfigured: boolean
}

type UpgradeQuote = { code: Plan; amount: number; fromPlan: Plan; paidUntil: string }
type FailedPurchase = { type: 'plan' | 'addon'; code: Plan | Addon }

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
  const [paymentPending, setPaymentPending] = useState(false)
  const [showUpgrades, setShowUpgrades] = useState(false)
  const [upgradeQuote, setUpgradeQuote] = useState<UpgradeQuote | null>(null)
  const [failedPurchase, setFailedPurchase] = useState<FailedPurchase | null>(null)

  async function load() {
    const response = await fetch('/api/billing/summary')
    const body = await response.json()
    if (!response.ok) throw new Error(body.error || 'Could not load billing')
    setData(body)
    return body as BillingData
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
    if (entitlements.active && plan && planOrder.indexOf(code) < planOrder.indexOf(plan)) return 'Downgrades are available after the current paid period.'
    if (entitlements.active && plan === code && new Date(subscription!.paid_until!).getTime() > Date.now() + 7 * 86400_000) return 'Renewal opens seven days before expiry.'
    return null
  }

  function addonCheckoutReason(addon: Addon, row: AddonState | undefined) {
    if (checkoutUnavailable) return checkoutUnavailable
    if (checkingOut) return 'Another Checkout is opening.'
    if (!entitlements.active) return 'Choose a base plan first.'
    if (!(ADDONS[addon].eligiblePlans as readonly string[]).includes(plan ?? '')) return 'Requires a Pro or Premium plan.'
    if (row && new Date(row.paid_until).getTime() > Date.now() + 7 * 86400_000) return 'Renewal opens seven days before expiry.'
    return null
  }

  async function quoteUpgrade(code: Plan) {
    setCheckingOut(code)
    setError('')
    setUpgradeQuote(null)
    try {
      const response = await fetch(`/api/billing/checkout/quote?plan=${code}`)
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'Could not quote upgrade')
      setUpgradeQuote({ code, amount: body.amount, fromPlan: body.fromPlan, paidUntil: body.paidUntil })
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not quote upgrade') }
    finally { setCheckingOut(null) }
  }

  async function buy(type: 'plan' | 'addon', code: Plan | Addon, quote?: UpgradeQuote) {
    setCheckingOut(code)
    setError('')
    setNotice('')
    setPaymentPending(false)
    setFailedPurchase(null)
    try {
      const response = await fetch('/api/billing/checkout', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, code, quote }),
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
      const checkout = new window.Razorpay({
        key: body.keyId, order_id: body.orderId, amount: body.amount, currency: 'INR', name: 'ReplyFlow staging',
        description: `${code.replaceAll('_', ' ')} · ${type === 'plan' && entitlements.active && plan !== code ? 'prorated upgrade' : 'monthly'} Test Mode`,
        handler: result => { setFailedPurchase(null); setError(''); setPaymentPending(true); setNotice('Checkout finished. Confirming payment with Razorpay…'); void (async () => {
          try {
            const verification = await fetch('/api/billing/checkout/verify', {
              method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(result),
            })
            const verified = await verification.json()
            if (!verification.ok) throw new Error(verified.error || 'Payment verification failed')
            setPaymentPending(!verified.captured)
            await load()
            if (verified.captured && type === 'plan' && quote) {
              setNotice(`Upgrade confirmed: ${planNames[code as Plan]}. Your new features are listed below. Paid through ${new Date(quote.paidUntil).toLocaleDateString('en-IN')}.`)
              setUpgradeQuote(null)
              setShowUpgrades(false)
            } else setNotice(verified.message)
          } catch (e) { setPaymentPending(false); setNotice(''); setError(e instanceof Error ? e.message : 'Payment verification failed. Use Check payment status to retry.') }
          finally { setCheckingOut(null) }
        })() },
        modal: { ondismiss: () => setCheckingOut(null) },
      })
      checkout.on('payment.failed', result => {
        setFailedPurchase({ type, code })
        setNotice('')
        setPaymentPending(false)
        setError(`Payment failed. No plan or add-on was activated.${result.error?.description ? ` ${result.error.description}` : ''}`)
      })
      checkout.open()
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not start Checkout'); setCheckingOut(null) }
  }

  async function checkPayment() {
    setCheckingPayment(true)
    setError('')
    setNotice('')
    setPaymentPending(false)
    try {
      const response = await fetch('/api/billing/checkout/reconcile', { method: 'POST' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'Could not check payment')
      const updated = await load()
      setPaymentPending(!body.applied)
      if (body.applied && updated.subscription?.plan && updated.subscription.plan !== data?.subscription?.plan) {
        setNotice(`Payment confirmed: ${planNames[updated.subscription.plan]}. Your current features are listed below.`)
        setUpgradeQuote(null)
        setShowUpgrades(false)
      } else setNotice(body.applied ? 'Captured payment confirmed. Your billing has been updated.' : 'No captured payment found yet. Check Razorpay payment and webhook status.')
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
    {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-red-50 p-4 text-sm text-red-700"><p>{error}</p>{failedPurchase && <button type="button" disabled={!!checkingOut} onClick={() => void (failedPurchase.type === 'plan' && entitlements.active ? quoteUpgrade(failedPurchase.code as Plan) : buy(failedPurchase.type, failedPurchase.code))} className="rounded-lg border border-red-300 px-3 py-2 font-medium disabled:opacity-50">Retry payment</button>}</div>}
    {notice && <p role="status" className={`rounded-xl p-4 text-sm ${paymentPending ? 'bg-amber-50 text-amber-900' : 'bg-green-50 text-green-800'}`}>{notice}</p>}
    <section className="rounded-2xl border bg-card p-6"><div className="flex flex-wrap items-start justify-between gap-5"><div><p className="text-sm text-muted-foreground">Current monthly plan</p><div className="mt-2 flex flex-wrap items-baseline gap-3"><h2 className="text-3xl font-semibold">{!data ? 'Loading…' : entitlements.active && plan ? planNames[plan] : 'No paid plan'}</h2>{entitlements.active && plan && <span className="text-lg text-muted-foreground">{money(PLANS[plan].monthlyPaise)} / month</span>}</div><p className="mt-2 text-sm text-muted-foreground">{entitlements.active ? `Paid through ${new Date(subscription!.paid_until!).toLocaleDateString('en-IN')}` : 'Choose a plan to use ReplyFlow.'}</p></div><div className="flex flex-wrap gap-3">{higherPlans.length > 0 && <button type="button" aria-expanded={showUpgrades} aria-controls="upgrade-options" onClick={() => setShowUpgrades(value => !value)} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-700">{entitlements.active ? 'Upgrade plan' : 'Choose a plan'}<ArrowUpRight className="h-4 w-4" /></button>}{entitlements.active && plan && <button type="button" disabled={!!planCheckoutReason(plan)} onClick={() => void buy('plan', plan)} className="rounded-lg border px-4 py-2.5 text-sm font-medium disabled:opacity-50">{checkingOut === plan ? 'Opening…' : 'Renew plan'}</button>}</div></div>{entitlements.active && plan && planCheckoutReason(plan) && <p className="mt-3 text-xs text-muted-foreground">{planCheckoutReason(plan)}</p>}<div className="mt-6 grid gap-3 border-t pt-5 sm:grid-cols-3"><p className="text-sm"><strong className="block text-xl">{entitlements.seats}</strong><span className="text-muted-foreground">Team seats</span></p><p className="text-sm"><strong className="block text-xl">{entitlements.tags}</strong><span className="text-muted-foreground">Tags</span></p><p className="text-sm"><strong className="block text-xl">{entitlements.numbers}</strong><span className="text-muted-foreground">WhatsApp numbers</span></p></div></section>
    {showUpgrades && <section id="upgrade-options" className="rounded-2xl border bg-card p-6"><div className="flex items-center justify-between gap-4"><div><h2 className="text-xl font-semibold">{entitlements.active ? 'Upgrade your plan' : 'Choose a monthly plan'}</h2><p className="mt-1 text-sm text-muted-foreground">{entitlements.active ? `Pay only the prorated difference today. Your paid-through date stays ${new Date(subscription!.paid_until!).toLocaleDateString('en-IN')}.` : 'One Checkout payment covers one month.'}</p></div><button type="button" onClick={() => setShowUpgrades(false)} className="text-sm font-medium underline underline-offset-4">Close</button></div><div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">{higherPlans.map(code => { const reason = planCheckoutReason(code); const planFeatures = features.filter(feature => feature.tier !== 'addon' && planOrder.indexOf(feature.tier as Plan) <= planOrder.indexOf(code) && planOrder.indexOf(feature.tier as Plan) > (entitlements.active && plan ? planOrder.indexOf(plan) : -1)); return <div key={code} className="flex flex-col rounded-xl border p-5"><p className="text-lg font-semibold">{planNames[code]}</p><p className="mt-1 text-2xl font-semibold">{money(PLANS[code].monthlyPaise)}<span className="text-sm font-normal text-muted-foreground"> / month</span></p><p className="mt-4 text-sm font-medium">{PLANS[code].seats} seats · {PLANS[code].tags} tags · {PLANS[code].numbers} WhatsApp number</p><ul className="mt-4 flex-1 space-y-2 text-sm text-muted-foreground">{planFeatures.map(feature => <li key={feature.name} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{feature.name}</li>)}</ul><button type="button" disabled={!!reason} onClick={() => void (entitlements.active ? quoteUpgrade(code) : buy('plan', code))} className="mt-6 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground">{checkingOut === code ? 'Loading…' : `Select ${planNames[code]}`}</button>{reason && <p className="mt-2 text-xs text-muted-foreground">{reason}</p>}</div> })}</div></section>}
    {showUpgrades && upgradeQuote && <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50 p-5"><div><p className="font-semibold">Upgrade to {planNames[upgradeQuote.code]}</p><p className="mt-1 text-sm">Pay {money(upgradeQuote.amount)} now. Your paid-through date remains {new Date(upgradeQuote.paidUntil).toLocaleDateString('en-IN')}.</p><p className="mt-1 text-xs text-muted-foreground">Prorated by remaining days. The full monthly price is {money(PLANS[upgradeQuote.code].monthlyPaise)}.</p></div><button type="button" disabled={!!checkingOut} onClick={() => void buy('plan', upgradeQuote.code, upgradeQuote)} className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white disabled:opacity-50">{checkingOut ? 'Opening…' : 'Continue to Razorpay'}</button></div>}
    <section className="grid gap-4 lg:grid-cols-[1.15fr_0.85fr]" aria-label="Plan features"><div className="rounded-3xl border bg-card p-6"><div className="flex items-center gap-2"><span className="rounded-lg bg-emerald-100 p-2 text-emerald-700"><Check className="h-4 w-4" /></span><h2 className="text-lg font-semibold">Included in your account</h2></div><p className="mt-2 text-sm text-muted-foreground">Features you can use right now.</p><ul className="mt-5 space-y-3">{currentFeatures.map(feature => <li key={feature.name} className="flex gap-3 text-sm"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{feature.name}</li>)}{currentFeatures.length === 0 && <li className="text-sm text-muted-foreground">No paid features until a plan is active.</li>}</ul></div><div className="rounded-3xl border bg-slate-50 p-6"><div className="flex items-center gap-2"><span className="rounded-lg bg-slate-200 p-2 text-slate-700"><ArrowUpRight className="h-4 w-4" /></span><h2 className="text-lg font-semibold">{nextPlan ? `Next up: ${planNames[nextPlan]}` : 'All tiers unlocked'}</h2></div>{nextPlan ? <><p className="mt-2 text-sm text-muted-foreground">What the next base plan includes.</p><div className="mt-5 grid grid-cols-2 gap-3 text-sm"><div className="rounded-xl bg-white p-3"><strong className="block text-xl">{PLANS[nextPlan].seats}</strong>base-plan seats</div><div className="rounded-xl bg-white p-3"><strong className="block text-xl">{PLANS[nextPlan].tags}</strong>base-plan tags</div></div><ul className="mt-4 space-y-3">{nextFeatures.map(feature => <li key={feature.name} className="flex gap-3 text-sm"><ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{feature.name}</li>)}</ul></> : <p className="mt-3 text-sm text-muted-foreground">You have the highest base plan. Add-ons are listed below.</p>}</div></section>
    {data?.checkoutConfigured && (data.pendingCheckout || paymentPending || !entitlements.active) && <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-5 text-sm"><div className="flex items-center gap-3"><CreditCard className="h-5 w-5 text-slate-500" /><p>{paymentPending ? 'Payment is awaiting capture. Access will update after confirmation.' : data.pendingCheckout ? 'A Checkout is still pending. Check its payment status or retry it.' : 'Already completed a test payment? Confirm it here.'}</p></div><button type="button" disabled={checkingPayment || !canEditSettings} onClick={() => void checkPayment()} className="rounded-lg border px-4 py-2 font-medium disabled:opacity-50">{checkingPayment ? 'Checking…' : 'Check payment status'}</button></div>}
    <section className="rounded-2xl border bg-card p-6"><h2 className="text-lg font-semibold">Monthly add-ons</h2><p className="mt-1 text-sm text-muted-foreground">Paid separately each month. Access ends with the add-on or base plan period.</p><div className="mt-5 divide-y">{(Object.keys(ADDONS) as Addon[]).map(addon => { const row = addons.find(item => item.addon === addon); const reason = addonCheckoutReason(addon, row); const active = entitlements.active && !!row && new Date(row.paid_until).getTime() > Date.now() && (ADDONS[addon].eligiblePlans as readonly string[]).includes(plan ?? ''); const pending = data?.pendingPurchases?.some(item => item.item_type === 'addon' && item.item_code === addon); const status = failedPurchase?.type === 'addon' && failedPurchase.code === addon ? 'Payment failed' : active ? 'Active' : pending ? 'Pending checkout' : row ? 'Expired' : 'Not active'; return <div key={addon} className="flex flex-wrap items-center justify-between gap-3 py-4 first:pt-0 last:pb-0"><div><p className="font-medium">{addonNames[addon]} <span className="ml-2 text-sm font-normal text-muted-foreground">{money(ADDONS[addon].monthlyPaise)} / month</span></p><p className="mt-1 text-xs text-muted-foreground"><span className="font-medium">{status}</span>{active && row ? ` · Paid through ${new Date(row.paid_until).toLocaleDateString('en-IN')}` : ''}</p>{reason && <p className="mt-1 text-xs text-amber-700">{reason}</p>}</div><button type="button" disabled={!!reason} onClick={() => void buy('addon', addon)} className="rounded-lg border px-4 py-2 text-sm font-medium disabled:opacity-50">{checkingOut === addon ? 'Opening…' : row ? 'Renew' : 'Add to account'}</button></div> })}</div></section>
    <p className="text-xs text-muted-foreground">Staging uses Razorpay Test Mode. No real charge is made. Each month requires a fresh payment; an in-app reminder appears seven days before expiry.</p>
  </div>
}
