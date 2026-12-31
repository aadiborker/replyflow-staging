'use client'

import { useState } from 'react'
import Link from 'next/link'
import type { WorkspaceStatus } from '@/lib/billing/admin-overview'

export type WorkspaceRow = {
  id: string
  name: string
  owner_name: string | null
  owner_email: string | null
  member_count: number
  whatsapp_status: string | null
  plan: string | null
  status: WorkspaceStatus
  paid_until: string | null
}

const date = (value: string | null) => value ? new Date(value).toLocaleDateString('en-IN') : '—'

export function WorkspaceDirectory({ rows }: { rows: WorkspaceRow[] }) {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [plan, setPlan] = useState('all')
  const filtered = rows.filter(row => {
    const matches = `${row.name} ${row.id} ${row.owner_name ?? ''} ${row.owner_email ?? ''}`.toLowerCase().includes(search.trim().toLowerCase())
    return matches && (status === 'all' || (status === 'attention' ? ['Expiring', 'Expired', 'Past due'].includes(row.status) : row.status === status)) && (plan === 'all' || row.plan === plan)
  })

  return <section className="rounded-2xl border border-[#dfe9e5] bg-white shadow-sm">
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#e9efec] p-5 sm:p-6">
      <div><h2 className="text-xl font-semibold">Company directory</h2><p className="mt-1 text-sm text-slate-500">Newest 50 workspaces. Search and filters apply to this list.</p></div>
      <div className="flex flex-wrap gap-2"><label className="sr-only" htmlFor="workspace-search">Search companies</label><input id="workspace-search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Company, owner, email, or ID" className="min-w-56 rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-emerald-500" /><label className="sr-only" htmlFor="workspace-status">Filter by status</label><select id="workspace-status" value={status} onChange={event => setStatus(event.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"><option value="all">All statuses</option><option value="attention">Needs attention</option><option value="Active">Active</option><option value="No plan">No plan</option><option value="Expired">Expired</option></select><label className="sr-only" htmlFor="workspace-plan">Filter by plan</label><select id="workspace-plan" value={plan} onChange={event => setPlan(event.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"><option value="all">All plans</option><option value="basic">Basic</option><option value="pro">Pro</option><option value="premium">Premium</option></select></div>
    </div>
    <div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-sm"><thead className="bg-[#f7faf8] text-xs uppercase tracking-wider text-slate-500"><tr><th scope="col" className="px-5 py-3">Company / workspace</th><th scope="col" className="px-5 py-3">Owner</th><th scope="col" className="px-5 py-3">Team</th><th scope="col" className="px-5 py-3">WhatsApp</th><th scope="col" className="px-5 py-3">Plan</th><th scope="col" className="px-5 py-3">Status</th><th scope="col" className="px-5 py-3">Paid through</th><th scope="col" className="px-5 py-3"><span className="sr-only">Details</span></th></tr></thead><tbody>{filtered.map(row => <tr key={row.id} className="border-t border-[#edf1ef]"><td className="px-5 py-4"><Link href={`/super-admin/companies/${row.id}`} className="font-semibold text-emerald-800 hover:underline">{row.name}</Link><span className="mt-1 block font-mono text-xs text-slate-400">{row.id.slice(0, 8)}</span></td><td className="px-5 py-4"><span className="block">{row.owner_name ?? 'Unknown'}</span><span className="block text-xs text-slate-500">{row.owner_email ?? 'No email recorded'}</span></td><td className="px-5 py-4">{row.member_count}</td><td className="px-5 py-4 capitalize">{row.whatsapp_status ?? 'Not connected'}</td><td className="px-5 py-4 capitalize">{row.plan ?? 'None'}</td><td className="px-5 py-4">{row.status}</td><td className="px-5 py-4 text-slate-600">{date(row.paid_until)}</td><td className="px-5 py-4"><Link href={`/super-admin/companies/${row.id}`} className="font-semibold text-emerald-700 hover:underline">View →</Link></td></tr>)}{filtered.length === 0 && <tr><td colSpan={8} className="px-5 py-10 text-center text-slate-500">No companies match this search.</td></tr>}</tbody></table></div>
  </section>
}
