'use client'

import { useEffect, useState } from 'react'
import { LockKeyhole, Wallet } from 'lucide-react'
import { useAuth } from '@/hooks/use-auth'
import { ADDONS, PLANS, type Addon, type Plan } from '@/lib/billing/catalog'
import { entitlementsAt, type AddonState, type SubscriptionState } from '@/lib/billing/entitlements'

type CheckoutResponse = { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }
declare global {
  interface Window { Razorpay?: new (options: { key: string; order_id: string; amount: number; currency: string; name: string; description: string; handler: (result: CheckoutResponse) => void; modal: { ondismiss: () => void } }) => { open: () => void } }
}

type BillingData = {
  subscription: (SubscriptionState & { billing_interval: string; cancel_at_period_end: boolean; razorpay_subscription_id: string | null }) | null
  addons: (AddonState & { cancel_at_period_end: boolean })[]
  pendingCheckout: boolean
  checkoutConfigured: boolean
}

const planNames: Record<Plan, string> = { basic: 'Basic', pro: 'Pro', premium: 'Premium' }
const addonNames: Record<Addon, string> = { visual_flows: 'Visual Flow builder', ai_agent: 'AI Agent', extra_agent: 'Extra agent' }
const money = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN')}`

export default function BillingPage() {
  const { canEditSettings } = useAuth()
  const [data, setData] = useState<BillingData | null>(null)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<Plan | 'expired' | null>(null)
  const [checkingOut, setCheckingOut] = useState<string | null>(null)
  const [checkingPayment, setCheckingPayment] = useState(false)
  const [notice, setNotice] = useState('')

  async function load() {
    const response = await fetch('/api/billing/summary')
    const body = await response.json()
    if (!response.ok) throw new Error(body.error || 'Could not load billing')
    setData(body)
  }

  useEffect(() => { void load().catch(e => setError(e.message)) }, [])

  const subscription = preview
    ? preview === 'expired'
      ? { plan: 'pro' as const, status: 'expired' as const, paid_until: new Date(Date.now() - 86400000).toISOString() }
      : { plan: preview, status: 'active' as const, paid_until: new Date(Date.now() + 30 * 86400000).toISOString() }
    : data?.subscription ?? null
  const addons = preview && preview !== 'basic' && preview !== 'expired'
    ? [{ addon: 'visual_flows' as const, quantity: 1, paid_until: new Date(Date.now() + 30 * 86400000).toISOString(), cancel_at_period_end: false }]
    : data?.addons ?? []
  const entitlements = entitlementsAt(subscription, addons)
  const plan = subscription?.plan ?? null
  const checkoutUnavailable = !data ? 'Billing is still loading.'
    : !data.checkoutConfigured ? 'Staging Razorpay keys or webhook secret are missing. Save all three in Vercel and redeploy.'
      : preview ? 'Select Actual account above to make a payment.'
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
    { name: 'Shared inbox, contacts, templates and broadcasts', available: entitlements.active, plan: 'Basic' },
    { name: 'Scheduled broadcasts and automations', available: entitlements.active && plan !== 'basic', plan: 'Pro' },
    { name: 'Advanced broadcast reports and store integrations', available: entitlements.active && plan !== 'basic', plan: 'Pro' },
    { name: 'Visual Flow builder', available: entitlements.visualFlows > 0, plan: 'Pro + add-on' },
    { name: 'AI Agent', available: entitlements.aiAgent, plan: 'Pro + add-on' },
    { name: 'Project APIs and priority support', available: entitlements.active && plan === 'premium', plan: 'Premium' },
  ]

  return <div className="mx-auto max-w-6xl space-y-6">
    <div><h1 className="text-3xl font-semibold">Plan and billing</h1><p className="mt-1 text-muted-foreground">See what your workspace can use and when add-ons end.</p></div>
    <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">{data?.checkoutConfigured ? 'Razorpay Checkout uses Test Mode on staging. No real charge is made.' : 'Razorpay Test Mode setup is pending. Checkout is disabled until test keys and webhook are configured.'} Each month requires a fresh payment. ReplyFlow shows an in-app reminder seven days before expiry. Preview controls change only what this page displays; wallet payments are not connected.</div>
    <div className="flex flex-wrap items-center gap-2" aria-label="Preview a customer plan">
      <span className="mr-2 text-sm font-medium">Preview as</span>
      {(['basic', 'pro', 'premium', 'expired'] as const).map(value => <button key={value} type="button" onClick={() => setPreview(value)} className={`rounded-lg border px-3 py-2 text-sm ${preview === value ? 'border-primary bg-primary/10 text-primary-text' : 'bg-background'}`}>{value === 'expired' ? 'Expired' : planNames[value]}</button>)}
      <button type="button" onClick={() => setPreview(null)} className="rounded-lg border px-3 py-2 text-sm">Actual account</button>
    </div>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{notice}</p>}
    {!preview && data?.checkoutConfigured && (data.pendingCheckout || !entitlements.active) && <div className="rounded-xl border p-4 text-sm"><p>If you already captured a Razorpay test payment, check its status here before starting another Checkout.</p><button type="button" disabled={checkingPayment || !canEditSettings} onClick={() => void checkPayment()} className="mt-3 rounded-lg border px-3 py-2 disabled:opacity-50">{checkingPayment ? 'Checking…' : 'Check payment status'}</button></div>}
    <div className="grid gap-4 md:grid-cols-3">
      <div className="rounded-2xl border bg-card p-5"><p className="text-sm text-muted-foreground">Current plan</p><p className="mt-2 text-2xl font-semibold">{!data && !preview ? 'Loading…' : plan ? planNames[plan] : 'No paid plan'}</p><p className="mt-2 text-sm">{entitlements.active ? `Paid through ${new Date(subscription!.paid_until!).toLocaleDateString('en-IN')}` : 'Paid features are locked'}</p></div>
      <div className="rounded-2xl border bg-card p-5"><p className="text-sm text-muted-foreground">Team seats</p><p className="mt-2 text-2xl font-semibold">{entitlements.seats}</p><p className="mt-2 text-sm">{entitlements.tags} tags · {entitlements.numbers} WhatsApp number</p></div>
      <div className="rounded-2xl border bg-card p-5"><p className="text-sm text-muted-foreground">Monthly plan price</p><p className="mt-2 text-2xl font-semibold">{plan ? money(PLANS[plan].monthlyPaise) : '—'}</p><p className="mt-2 text-sm">Razorpay Test Mode</p></div>
    </div>
    <section className="rounded-2xl border bg-card p-5"><h2 className="text-xl font-semibold">Choose a monthly plan</h2><div className="mt-4 grid gap-3 md:grid-cols-3">{(Object.keys(PLANS) as Plan[]).map(code => { const reason = planCheckoutReason(code); return <div key={code} className="rounded-xl border p-4"><p className="font-semibold">{planNames[code]}</p><p className="mt-1 text-sm text-muted-foreground">{money(PLANS[code].monthlyPaise)}/month</p><button type="button" disabled={!!reason} aria-describedby={reason ? `checkout-reason-${code}` : undefined} onClick={() => void buy('plan', code)} className="mt-3 rounded-lg border px-3 py-2 text-sm disabled:opacity-50">{checkingOut === code ? 'Opening…' : entitlements.active && plan === code ? 'Renew for one month' : 'Test Checkout'}</button>{reason && <p id={`checkout-reason-${code}`} className="mt-2 text-xs text-muted-foreground">{reason}</p>}</div> })}</div></section>
    <section className="rounded-2xl border bg-card p-5"><h2 className="text-xl font-semibold">Your features</h2><div className="mt-4 grid gap-3 md:grid-cols-2">{features.map(feature => <div key={feature.name} className={`flex items-start justify-between gap-4 rounded-xl border p-4 ${feature.available ? '' : 'bg-muted/50'}`}><div><p className="font-medium">{feature.name}</p><p className="mt-1 text-xs text-muted-foreground">{feature.available ? 'Available' : `Requires ${feature.plan}`}</p></div>{feature.available ? <span className="text-green-700">✓</span> : <LockKeyhole aria-label="Locked" className="h-4 w-4 shrink-0 text-muted-foreground" />}</div>)}</div></section>
    <section className="rounded-2xl border bg-card p-5"><h2 className="text-xl font-semibold">Monthly add-ons</h2><p className="mt-1 text-sm text-muted-foreground">Each payment covers one month. An add-on stops when its paid period or the base plan ends.</p><div className="mt-4 space-y-3">{(Object.keys(ADDONS) as Addon[]).map(addon => { const row = addons.find(item => item.addon === addon); const canRenew = !row || new Date(row.paid_until).getTime() <= Date.now() + 7 * 86400_000; return <div key={addon} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"><div><p className="font-medium">{addonNames[addon]} <span className="text-sm font-normal text-muted-foreground">{money(ADDONS[addon].monthlyPaise)}/month</span></p><p className="text-xs text-muted-foreground">{row ? `Paid through ${new Date(row.paid_until).toLocaleDateString('en-IN')}` : 'Not active'}</p></div><button type="button" disabled={!data?.checkoutConfigured || !!checkingOut || !!preview || !canEditSettings || !entitlements.active || !(ADDONS[addon].eligiblePlans as readonly string[]).includes(plan ?? '') || !canRenew} onClick={() => void buy('addon', addon)} className="rounded-lg border px-3 py-2 text-sm disabled:opacity-50">{checkingOut === addon ? 'Opening…' : row ? 'Renew for one month' : 'Test Checkout'}</button></div> })}</div></section>
    <section className="rounded-2xl border bg-card p-5"><div className="flex items-center gap-2"><Wallet className="h-5 w-5" /><h2 className="text-xl font-semibold">Wallet preview</h2></div><p className="mt-3 text-sm text-muted-foreground">Wallet balance, top-ups, and WhatsApp charge deductions will appear here when payment processing is ready.</p><div className="mt-4 rounded-xl bg-muted p-4"><p className="text-xs text-muted-foreground">Available balance</p><p className="text-2xl font-semibold">Not available yet</p></div><button type="button" disabled className="mt-4 rounded-lg border px-4 py-2 opacity-50">Add money · coming soon</button></section>
  </div>
}
