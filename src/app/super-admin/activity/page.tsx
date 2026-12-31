import type { Metadata } from 'next'
import Link from 'next/link'
import { requireSuperAdmin } from '@/lib/billing/admin-access'

export const metadata: Metadata = { title: 'Activity · Super Admin', robots: { index: false, follow: false } }

export default async function ActivityPage() {
  const db = await requireSuperAdmin()
  const activity = await db.from('billing_audit').select('id,account_id,action,created_at').order('created_at', { ascending: false }).limit(50)
  const ids = [...new Set((activity.data ?? []).map(row => row.account_id).filter((id): id is string => !!id))]
  const accounts = ids.length ? await db.from('accounts').select('id,name').in('id', ids) : { data: [], error: null }
  if (activity.error || accounts.error) return <main className="p-8"><h1 className="text-2xl font-semibold">Activity</h1><p role="alert" className="mt-4 text-red-700">Could not load activity. Refresh to retry.</p></main>

  const names = new Map((accounts.data ?? []).map(row => [row.id, row.name]))
  return <main className="mx-auto max-w-6xl space-y-6 px-4 py-7 sm:px-8 sm:py-10"><header><p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-700">Audit trail</p><h1 className="mt-2 text-3xl font-semibold">Activity</h1><p className="mt-2 text-sm text-slate-500">Latest 50 recorded billing events across companies.</p></header><section className="rounded-2xl border bg-white p-6 shadow-sm"><div className="divide-y">{(activity.data ?? []).map(event => <div key={event.id} className="flex flex-wrap items-center justify-between gap-3 py-4 text-sm"><div><strong className="capitalize">{event.action.replaceAll('_', ' ')}</strong><p className="mt-1 text-slate-500">{event.account_id ? <Link href={`/super-admin/companies/${event.account_id}`} className="text-emerald-800 hover:underline">{names.get(event.account_id) ?? event.account_id.slice(0, 8)}</Link> : 'Platform'}</p></div><time className="text-slate-500" dateTime={event.created_at}>{new Date(event.created_at).toLocaleString('en-IN')}</time></div>)}{!activity.data?.length && <p className="py-8 text-center text-sm text-slate-500">No billing activity recorded yet.</p>}</div></section></main>
}
