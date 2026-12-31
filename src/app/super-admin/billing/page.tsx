import type { Metadata } from 'next'
import Link from 'next/link'
import { requireSuperAdmin } from '@/lib/billing/admin-access'

export const metadata: Metadata = { title: 'Billing · Super Admin', robots: { index: false, follow: false } }

const date = (value: string) => new Date(value).toLocaleString('en-IN')
const money = (paise: number | null) => paise == null ? '—' : `₹${(paise / 100).toLocaleString('en-IN')}`

export default async function BillingPage() {
  const db = await requireSuperAdmin()
  const checkouts = await db.from('billing_checkout_intents').select('id,account_id,item_type,item_code,state,amount_paise,created_at').order('created_at', { ascending: false }).limit(50)
  const ids = [...new Set((checkouts.data ?? []).map(row => row.account_id))]
  const accounts = ids.length ? await db.from('accounts').select('id,name').in('id', ids) : { data: [], error: null }
  if (checkouts.error || accounts.error) return <main className="p-8"><h1 className="text-2xl font-semibold">Billing</h1><p role="alert" className="mt-4 text-red-700">Could not load billing records. Refresh to retry.</p></main>

  const names = new Map((accounts.data ?? []).map(row => [row.id, row.name]))
  const rows = checkouts.data ?? []
  return <main className="mx-auto max-w-6xl space-y-6 px-4 py-7 sm:px-8 sm:py-10">
    <header><p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-700">Test Mode</p><h1 className="mt-2 text-3xl font-semibold">Billing</h1><p className="mt-2 text-sm text-slate-500">Latest 50 Razorpay Checkout records, linked to their companies.</p></header>
    <section aria-label="Checkout summary" className="grid gap-4 sm:grid-cols-3"><div className="rounded-2xl border bg-white p-5"><p className="text-sm text-slate-500">Paid</p><p className="mt-2 text-3xl font-semibold text-emerald-700">{rows.filter(row => row.state === 'paid').length}</p></div><div className="rounded-2xl border bg-white p-5"><p className="text-sm text-slate-500">Ready to pay</p><p className="mt-2 text-3xl font-semibold text-amber-700">{rows.filter(row => row.state === 'ready').length}</p></div><div className="rounded-2xl border bg-white p-5"><p className="text-sm text-slate-500">Failed</p><p className="mt-2 text-3xl font-semibold text-rose-700">{rows.filter(row => row.state === 'failed').length}</p></div></section>
    <section className="rounded-2xl border bg-white p-6 shadow-sm"><h2 className="text-lg font-semibold">Checkout history</h2><p className="mt-1 text-sm text-slate-500">Counts above and rows below cover only the latest 50 records.</p><div className="mt-4 overflow-x-auto"><table className="w-full min-w-[700px] text-left text-sm"><thead className="border-b text-xs uppercase tracking-wider text-slate-500"><tr><th scope="col" className="py-3">Company</th><th scope="col">Item</th><th scope="col">Amount</th><th scope="col">Status</th><th scope="col">Created</th></tr></thead><tbody>{rows.map(row => <tr key={row.id} className="border-b last:border-0"><td className="py-3"><Link href={`/super-admin/companies/${row.account_id}`} className="font-semibold text-emerald-800 hover:underline">{names.get(row.account_id) ?? row.account_id.slice(0, 8)}</Link></td><td className="capitalize">{row.item_code.replaceAll('_', ' ')}</td><td>{money(row.amount_paise)}</td><td className="capitalize">{row.state}</td><td className="text-slate-500">{date(row.created_at)}</td></tr>)}{rows.length === 0 && <tr><td colSpan={5} className="py-8 text-center text-slate-500">No Checkout attempts yet.</td></tr>}</tbody></table></div></section>
    <p className="text-xs text-slate-500">A ready Checkout is not proof of payment. Payment status is recorded by the billing backend.</p>
  </main>
}
