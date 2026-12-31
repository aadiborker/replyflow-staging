'use client'

import { useState } from 'react'
import type { WorkspaceStatus } from '@/lib/billing/admin-overview'

export type WorkspaceRow = {
  id: string
  name: string
  created_at: string
  owner_name: string | null
  owner_email: string | null
  member_count: number
  whatsapp_status: string | null
  whatsapp_phone_id: string | null
  plan: string | null
  status: WorkspaceStatus
  paid_until: string | null
  addons: { addon: string; quantity: number; paid_until: string }[]
  checkouts: { item_type: string; item_code: string; state: string; amount_paise: number | null; created_at: string }[]
}

const statusStyle: Record<WorkspaceStatus, string> = {
  Active: 'bg-emerald-50 text-emerald-800',
  Expiring: 'bg-amber-50 text-amber-800',
  'Past due': 'bg-amber-50 text-amber-800',
  Cancelled: 'bg-slate-100 text-slate-700',
  Expired: 'bg-rose-50 text-rose-800',
  'No plan': 'bg-slate-100 text-slate-700',
}

const date = (value: string | null) => value ? new Date(value).toLocaleDateString('en-IN') : '—'

export function WorkspaceDirectory({ rows }: { rows: WorkspaceRow[] }) {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [planFilter, setPlanFilter] = useState('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const filtered = rows.filter(row => {
    const matches = `${row.name} ${row.id} ${row.owner_name ?? ''} ${row.owner_email ?? ''}`.toLowerCase().includes(search.trim().toLowerCase())
    return matches && (filter === 'all' || (filter === 'attention' ? !['Active', 'No plan'].includes(row.status) : row.status === filter)) && (planFilter === 'all' || row.plan === planFilter)
  })
  const selected = rows.find(row => row.id === selectedId)

  return <section id="workspaces" className="rounded-2xl border border-[#dfe9e5] bg-white shadow-sm">
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#e9efec] p-6">
      <div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-700">Workspace directory</p><h2 className="mt-1 text-xl font-semibold">Companies and workspaces</h2><p className="mt-1 text-sm text-slate-500">Showing the 50 newest workspaces. Search and filters apply to this list.</p></div>
      <div className="flex flex-wrap gap-2"><label className="sr-only" htmlFor="workspace-search">Search workspaces</label><input id="workspace-search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Company, owner, email, or ID" className="min-w-56 rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-emerald-500" /><label className="sr-only" htmlFor="workspace-filter">Filter workspaces by status</label><select id="workspace-filter" value={filter} onChange={event => setFilter(event.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"><option value="all">All statuses</option><option value="attention">Needs attention</option><option value="Active">Active</option><option value="No plan">No plan</option></select><label className="sr-only" htmlFor="workspace-plan">Filter workspaces by plan</label><select id="workspace-plan" value={planFilter} onChange={event => setPlanFilter(event.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"><option value="all">All plans</option><option value="basic">Basic</option><option value="pro">Pro</option><option value="premium">Premium</option></select></div>
    </div>
    <div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm"><thead className="bg-[#f7faf8] text-xs uppercase tracking-wider text-slate-500"><tr><th scope="col" className="px-6 py-3">Company / workspace</th><th scope="col" className="px-6 py-3">Owner</th><th scope="col" className="px-6 py-3">Team</th><th scope="col" className="px-6 py-3">Plan</th><th scope="col" className="px-6 py-3">Status</th><th scope="col" className="px-6 py-3">Paid through</th><th scope="col" className="px-6 py-3"><span className="sr-only">Details</span></th></tr></thead><tbody>{filtered.map(row => <tr key={row.id} className="border-t border-[#edf1ef]"><td className="px-6 py-4"><span className="font-semibold">{row.name}</span><span className="mt-1 block font-mono text-xs text-slate-400">{row.id.slice(0, 8)}</span></td><td className="px-6 py-4"><span className="block">{row.owner_name ?? 'Unknown'}</span><span className="block text-xs text-slate-500">{row.owner_email ?? 'No email recorded'}</span></td><td className="px-6 py-4">{row.member_count}</td><td className="px-6 py-4 capitalize">{row.plan ?? 'None'}</td><td className="px-6 py-4"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyle[row.status]}`}>{row.status}</span></td><td className="px-6 py-4 text-slate-600">{date(row.paid_until)}</td><td className="px-6 py-4 text-right"><button type="button" onClick={() => setSelectedId(row.id)} className="font-semibold text-emerald-700 hover:underline">View details</button></td></tr>)}{filtered.length === 0 && <tr><td colSpan={7} className="px-6 py-10 text-center text-slate-500">No workspaces match this search.</td></tr>}</tbody></table></div>
    {selected && <div className="border-t border-[#e9efec] bg-[#fbfdfb] p-6" aria-live="polite"><div className="flex items-start justify-between gap-3"><div><h3 className="text-lg font-semibold">{selected.name}</h3><p className="mt-1 font-mono text-xs text-slate-500">{selected.id}</p></div><button type="button" onClick={() => setSelectedId(null)} className="rounded-lg border px-3 py-1.5 text-sm">Close</button></div><div className="mt-5 grid gap-5 text-sm sm:grid-cols-3"><div><p className="font-semibold">Company account</p><p className="mt-2 text-slate-600">Owner: {selected.owner_name ?? 'Unknown'}</p><p className="break-all text-slate-600">{selected.owner_email ?? 'No email recorded'}</p><p className="text-slate-600">{selected.member_count} team members · joined {date(selected.created_at)}</p><p className="mt-2 text-slate-600">WhatsApp: {selected.whatsapp_status ?? 'Not connected'}</p>{selected.whatsapp_phone_id && <p className="break-all text-xs text-slate-500">Phone ID: {selected.whatsapp_phone_id}</p>}</div><div><p className="font-semibold">Plan and add-ons</p><p className="mt-2 capitalize text-slate-600">{selected.plan ?? 'None'} · {selected.status}</p><p className="text-slate-600">Paid through {date(selected.paid_until)}</p>{selected.addons.length ? selected.addons.map(addon => <p key={addon.addon} className="mt-2 text-slate-600">{addon.addon.replaceAll('_', ' ')} × {addon.quantity} · through {date(addon.paid_until)}</p>) : <p className="mt-2 text-slate-500">No add-ons</p>}</div><div><p className="font-semibold">Recent Checkouts · Test Mode</p>{selected.checkouts.length ? selected.checkouts.map((checkout, index) => <p key={`${checkout.created_at}-${index}`} className="mt-2 text-slate-600">{checkout.item_code.replaceAll('_', ' ')} · {checkout.state} · {date(checkout.created_at)}</p>) : <p className="mt-2 text-slate-500">No recent Checkouts</p>}</div></div></div>}
  </section>
}
