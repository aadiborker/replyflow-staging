import type { Metadata } from 'next'
import Link from 'next/link'
import { requireSuperAdmin } from '@/lib/billing/admin-access'
import { workspaceStatus } from '@/lib/billing/admin-overview'

export const metadata: Metadata = { title: 'Super Admin overview', robots: { index: false, follow: false } }

const date = (value: string) => new Date(value).toLocaleDateString('en-IN')

export default async function SuperAdminPage() {
  const db = await requireSuperAdmin()
  const [accounts, users, paid, recentAccounts, checkouts] = await Promise.all([
    db.from('accounts').select('id', { count: 'exact', head: true }),
    db.from('profiles').select('id', { count: 'exact', head: true }),
    db.from('account_subscriptions').select('account_id', { count: 'exact', head: true }).in('status', ['active', 'past_due', 'cancelled']).gt('paid_until', new Date().toISOString()),
    db.from('accounts').select('id,name,created_at').order('created_at', { ascending: false }).limit(50),
    db.from('billing_checkout_intents').select('account_id,state').order('created_at', { ascending: false }).limit(50),
  ])
  const accountIds = (recentAccounts.data ?? []).map(account => account.id)
  const subscriptions = accountIds.length ? await db.from('account_subscriptions').select('account_id,plan,status,paid_until').in('account_id', accountIds) : { data: [], error: null }
  if ([accounts, users, paid, recentAccounts, checkouts, subscriptions].some(result => result.error)) {
    return <main className="p-8"><h1 className="text-2xl font-semibold">Overview</h1><p role="alert" className="mt-4 text-red-700">Could not load platform data. Refresh to retry.</p></main>
  }

  const plans = new Map((subscriptions.data ?? []).map(row => [row.account_id, row]))
  const attention = (recentAccounts.data ?? []).map(account => ({ ...account, subscription: plans.get(account.id) ?? null })).filter(account => ['Expiring', 'Expired', 'Past due'].includes(workspaceStatus(account.subscription)))
  const unfinished = (checkouts.data ?? []).filter(checkout => checkout.state === 'ready').length

  return <main className="mx-auto max-w-6xl space-y-7 px-4 py-7 sm:px-8 sm:py-10">
    <header><p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-700">Platform overview</p><h1 className="mt-2 text-3xl font-semibold">Good to see you.</h1><p className="mt-2 text-sm text-slate-500">A clear view of workspaces and billing that need attention.</p></header>
    <section aria-label="Platform snapshot" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <div className="rounded-2xl border bg-white p-5 shadow-sm"><p className="text-sm text-slate-500">Companies</p><p className="mt-2 text-3xl font-semibold">{accounts.count ?? 0}</p><p className="mt-1 text-xs text-slate-500">All workspaces</p></div>
      <div className="rounded-2xl border bg-white p-5 shadow-sm"><p className="text-sm text-slate-500">Users</p><p className="mt-2 text-3xl font-semibold">{users.count ?? 0}</p><p className="mt-1 text-xs text-slate-500">Across the platform</p></div>
      <div className="rounded-2xl border bg-white p-5 shadow-sm"><p className="text-sm text-slate-500">Paid access now</p><p className="mt-2 text-3xl font-semibold text-emerald-700">{paid.count ?? 0}</p><p className="mt-1 text-xs text-slate-500">Paid-through date is in the future</p></div>
      <div className="rounded-2xl border bg-white p-5 shadow-sm"><p className="text-sm text-slate-500">Needs attention</p><p className="mt-2 text-3xl font-semibold text-amber-700">{attention.length}</p><p className="mt-1 text-xs text-slate-500">Among the newest 50 companies</p></div>
    </section>
    <div className="grid gap-5 lg:grid-cols-[1.6fr_1fr]">
      <section className="rounded-2xl border bg-white p-6 shadow-sm"><div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">Needs attention</h2><Link href="/super-admin/companies" className="text-sm font-semibold text-emerald-700 hover:underline">All companies →</Link></div><div className="mt-3 divide-y">{attention.slice(0, 6).map(account => <Link key={account.id} href={`/super-admin/companies/${account.id}`} className="flex items-center justify-between gap-3 py-3 text-sm hover:text-emerald-700"><span><strong className="block">{account.name}</strong><span className="text-slate-500">{workspaceStatus(account.subscription)} · {account.subscription?.plan ?? 'No plan'}</span></span><span className="text-slate-500">{account.subscription?.paid_until ? date(account.subscription.paid_until) : '—'}</span></Link>)}{attention.length === 0 && <p className="py-6 text-sm text-slate-500">No expiring, expired, or past-due plans among the newest 50 companies.</p>}</div></section>
      <section className="rounded-2xl border bg-white p-6 shadow-sm"><h2 className="text-lg font-semibold">Checkout follow-up</h2><p className="mt-4 text-4xl font-semibold">{unfinished}</p><p className="mt-2 text-sm text-slate-500">Ready Checkouts among the latest 50 records</p><p className="mt-6 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">Ready means checkout started. Confirm capture before treating a payment as complete.</p><Link href="/super-admin/billing" className="mt-5 inline-block text-sm font-semibold text-emerald-700 hover:underline">Review billing →</Link></section>
    </div>
    <section className="rounded-2xl border bg-white p-6 shadow-sm"><div className="flex items-center justify-between gap-3"><h2 className="text-lg font-semibold">Newest companies</h2><Link href="/super-admin/companies" className="text-sm font-semibold text-emerald-700 hover:underline">Open directory →</Link></div><div className="mt-4 divide-y">{(recentAccounts.data ?? []).slice(0, 5).map(account => <Link key={account.id} href={`/super-admin/companies/${account.id}`} className="flex items-center justify-between py-3 text-sm hover:text-emerald-700"><span className="font-medium">{account.name}</span><span className="text-slate-500">Joined {date(account.created_at)}</span></Link>)}{!recentAccounts.data?.length && <p className="py-5 text-sm text-slate-500">No companies yet.</p>}</div></section>
    <p className="text-xs text-slate-500">Read-only staging view. The attention and Checkout figures show the latest 50 records in each list.</p>
  </main>
}
