'use client'

import { useState } from 'react'

type Member = { user_id: string; full_name: string; email: string; account_role: string | null }
type Addon = { addon: string; quantity: number; paid_until: string }
type Checkout = { id: string; item_code: string; state: string; amount_paise: number | null; created_at: string }
type Activity = { id: string; title: string; detail: string; created_at: string; timeLabel: string }

const date = (value: string | null) => value ? new Date(value).toLocaleDateString('en-IN') : '—'
const money = (paise: number | null) => paise == null ? '—' : `₹${(paise / 100).toLocaleString('en-IN')}`
const tabs = ['Subscription', 'Team', 'WhatsApp', 'Payments', 'Activity'] as const

export function CompanyTabs({ subscription, addons, members, whatsapp, checkouts, activity }: {
  subscription: { plan: string; status: string; paid_until: string | null; billing_interval: string } | null
  addons: Addon[]
  members: Member[]
  whatsapp: { status: string; phone_number_id: string; connected_at: string | null } | null
  checkouts: Checkout[]
  activity: Activity[]
}) {
  const [tab, setTab] = useState<(typeof tabs)[number]>('Subscription')
  return <section className="rounded-2xl border bg-white shadow-sm">
    <div role="group" aria-label="Company details" className="flex gap-1 overflow-x-auto border-b px-4 pt-3 sm:px-6">{tabs.map(item => <button key={item} type="button" aria-pressed={tab === item} onClick={() => setTab(item)} className={`shrink-0 border-b-2 px-4 py-3 text-sm font-semibold ${tab === item ? 'border-emerald-600 text-emerald-800' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{item}</button>)}</div>
    <div className="min-h-64 p-6 text-sm" aria-live="polite">
      {tab === 'Subscription' && <div className="space-y-6"><div className="grid gap-4 sm:grid-cols-3"><div><p className="text-slate-500">Plan</p><p className="mt-1 text-lg font-semibold capitalize">{subscription?.plan ?? 'No plan'}</p></div><div><p className="text-slate-500">Status</p><p className="mt-1 text-lg font-semibold capitalize">{subscription?.status ?? 'No subscription'}</p></div><div><p className="text-slate-500">Paid through</p><p className="mt-1 text-lg font-semibold">{date(subscription?.paid_until ?? null)}</p></div></div><div><h3 className="font-semibold">Add-ons</h3>{addons.length ? addons.map(addon => <p key={addon.addon} className="mt-2 capitalize text-slate-600">{addon.addon.replaceAll('_', ' ')} × {addon.quantity} · through {date(addon.paid_until)}</p>) : <p className="mt-2 text-slate-500">No add-ons</p>}</div></div>}
      {tab === 'Team' && <div><h3 className="font-semibold">{members.length} members</h3><div className="mt-3 divide-y">{members.map(member => <div key={member.user_id} className="flex flex-wrap justify-between gap-2 py-3"><span><strong className="block">{member.full_name}</strong><span className="text-slate-500">{member.email}</span></span><span className="capitalize text-slate-500">{member.account_role ?? 'Member'}</span></div>)}{members.length === 0 && <p className="py-3 text-slate-500">No members recorded.</p>}</div></div>}
      {tab === 'WhatsApp' && <div className="grid gap-4 sm:grid-cols-3"><div><p className="text-slate-500">Connection</p><p className="mt-1 font-semibold capitalize">{whatsapp?.status ?? 'Not connected'}</p></div><div><p className="text-slate-500">Phone number ID</p><p className="mt-1 break-all font-mono">{whatsapp?.phone_number_id ?? '—'}</p></div><div><p className="text-slate-500">Connected on</p><p className="mt-1">{date(whatsapp?.connected_at ?? null)}</p></div></div>}
      {tab === 'Payments' && <div><h3 className="font-semibold">Recent Checkouts · Test Mode</h3><div className="mt-3 divide-y">{checkouts.map(row => <div key={row.id} className="flex flex-wrap justify-between gap-2 py-3"><span className="capitalize">{row.item_code.replaceAll('_', ' ')} · {row.state}</span><span className="text-slate-500">{money(row.amount_paise)} · {date(row.created_at)}</span></div>)}{checkouts.length === 0 && <p className="py-3 text-slate-500">No Checkout records yet.</p>}</div></div>}
      {tab === 'Activity' && <div><h3 className="font-semibold">Recent billing history</h3><p className="mt-1 text-slate-500">Checkout dates show when checkout began, not when payment completed.</p><div className="mt-3 divide-y">{activity.map(row => <div key={row.id} className="flex flex-wrap justify-between gap-2 py-3"><span><strong className="block font-semibold capitalize">{row.title}</strong><span className="text-slate-500">{row.detail}</span></span><span className="text-slate-500">{row.timeLabel}: {date(row.created_at)}</span></div>)}{activity.length === 0 && <p className="py-3 text-slate-500">No billing history yet.</p>}</div></div>}
    </div>
  </section>
}
