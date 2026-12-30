import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { billingAdmin } from '@/lib/billing/server'

export const metadata: Metadata = { title: 'Super Admin', robots: { index: false, follow: false } }

export default async function SuperAdminPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const db = billingAdmin()
  const { data: admin, error: adminError } = await db.from('platform_admins').select('user_id').eq('user_id', user.id).maybeSingle()
  if (adminError || !admin) notFound()

  const [accountsResult, profilesResult, subscriptionsResult] = await Promise.all([
    db.from('accounts').select('id,name,created_at').order('created_at', { ascending: false }).limit(50),
    db.from('profiles').select('*', { count: 'exact', head: true }),
    db.from('account_subscriptions').select('account_id,plan,status,paid_until'),
  ])
  if (accountsResult.error || profilesResult.error || subscriptionsResult.error) {
    return <main className="mx-auto max-w-5xl p-8"><h1 className="text-2xl font-semibold">Super Admin</h1><p role="alert" className="mt-4 text-red-700">Could not load platform data. Refresh to retry.</p></main>
  }
  const accounts = accountsResult.data ?? []
  const subscriptions = subscriptionsResult.data ?? []
  const subscriptionByAccount = new Map(subscriptions.map(row => [row.account_id, row]))
  const paid = subscriptions.filter(row => row.status === 'active').length

  return <main className="min-h-screen bg-[#f4f8f7] px-5 py-8 text-foreground sm:px-10 sm:py-10">
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#123044] via-[#164c50] to-[#187a61] p-7 text-white shadow-xl shadow-[#123044]/15 sm:p-9">
        <div aria-hidden="true" className="pointer-events-none absolute -right-12 -top-32 h-80 w-80 rounded-full border border-white/20 shadow-[0_0_0_55px_rgba(255,255,255,0.04),0_0_0_110px_rgba(255,255,255,0.03)]" />
        <div className="relative flex flex-wrap items-start justify-between gap-6">
          <div><p className="text-xs font-bold uppercase tracking-[0.22em] text-emerald-200">ReplyFlow · Internal</p><h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Super Admin</h1><p className="mt-2 max-w-xl text-sm text-white/80">A clear view of workspaces, people, and subscription status.</p><span className="mt-5 inline-flex rounded-full border border-white/25 bg-white/10 px-3 py-1 text-xs font-medium">Read-only staging preview</span></div>
          <Link href="/dashboard" className="relative rounded-xl border border-white/30 bg-white/10 px-4 py-2.5 text-sm font-medium transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">Customer dashboard ↗</Link>
        </div>
      </header>
      <section className="grid gap-4 sm:grid-cols-3" aria-label="Platform metrics">
        <div className="rounded-2xl border border-[#dfebe7] border-t-4 border-t-emerald-500 bg-card p-6 shadow-sm"><p className="text-sm font-medium text-muted-foreground">Recent accounts</p><p className="mt-3 text-4xl font-semibold tracking-tight">{accounts.length}{accounts.length === 50 ? '+' : ''}</p><p className="mt-2 text-xs text-muted-foreground">Latest workspaces shown below</p></div>
        <div className="rounded-2xl border border-[#dfebe7] border-t-4 border-t-sky-500 bg-card p-6 shadow-sm"><p className="text-sm font-medium text-muted-foreground">Users</p><p className="mt-3 text-4xl font-semibold tracking-tight">{profilesResult.count ?? 0}</p><p className="mt-2 text-xs text-muted-foreground">Across the platform</p></div>
        <div className="rounded-2xl border border-[#dfebe7] border-t-4 border-t-violet-500 bg-card p-6 shadow-sm"><p className="text-sm font-medium text-muted-foreground">Subscriptions marked active</p><p className="mt-3 text-4xl font-semibold tracking-tight">{paid}</p><p className="mt-2 text-xs text-muted-foreground">Current billing records</p></div>
      </section>
      <section className="overflow-hidden rounded-2xl border border-[#dfebe7] bg-card shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e8efed] p-6"><div><h2 className="text-xl font-semibold tracking-tight">Recent accounts</h2><p className="mt-1 text-sm text-muted-foreground">Latest 50 workspaces · plan controls follow payment processing</p></div><span className="rounded-full bg-[#edf7f2] px-3 py-1 text-xs font-semibold text-primary-text">Workspace directory</span></div><div className="overflow-x-auto"><table className="w-full min-w-[640px] text-left text-sm"><thead className="bg-[#f5f8f7] text-xs uppercase tracking-wider text-muted-foreground"><tr><th scope="col" className="px-6 py-4">Workspace</th><th scope="col" className="px-6 py-4">Plan</th><th scope="col" className="px-6 py-4">Status</th><th scope="col" className="px-6 py-4">Paid through</th></tr></thead><tbody>{accounts.map(account => { const subscription = subscriptionByAccount.get(account.id); return <tr key={account.id} className="border-t border-[#edf1f0] hover:bg-[#f8fbfa]"><td className="px-6 py-4 font-semibold">{account.name}</td><td className="px-6 py-4 capitalize">{subscription?.plan ?? 'None'}</td><td className="px-6 py-4"><span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${subscription?.status === 'active' ? 'bg-emerald-50 text-emerald-800' : subscription?.status === 'past_due' ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-700'}`}>{subscription?.status?.replace('_', ' ') ?? 'No subscription'}</span></td><td className="px-6 py-4 text-muted-foreground">{subscription?.paid_until ? new Date(subscription.paid_until).toLocaleDateString('en-IN') : '—'}</td></tr> })}{accounts.length === 0 && <tr><td colSpan={4} className="px-6 py-12 text-center text-muted-foreground">No workspaces yet.</td></tr>}</tbody></table></div></section>
      <section className="rounded-2xl border border-[#dfebe7] bg-card p-6 shadow-sm"><h2 className="text-lg font-semibold">Payments and wallet</h2><p className="mt-2 text-sm text-muted-foreground">No payment or wallet figures are shown while checkout and wallet accounting are unconnected.</p></section>
    </div>
  </main>
}
