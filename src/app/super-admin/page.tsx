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

  return <main className="min-h-screen bg-background px-5 py-8 text-foreground sm:px-10">
    <div className="mx-auto max-w-6xl space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4"><div><p className="text-sm font-semibold uppercase tracking-wider text-primary-text">ReplyFlow · Internal</p><h1 className="mt-1 text-3xl font-semibold">Super Admin</h1><p className="mt-2 text-muted-foreground">Platform overview · read-only staging preview</p></div><Link href="/dashboard" className="rounded-lg border px-4 py-2 text-sm">Customer dashboard</Link></div>
      <div className="grid gap-4 sm:grid-cols-3"><div className="rounded-2xl border bg-card p-6"><p className="text-sm text-muted-foreground">Accounts</p><p className="mt-2 text-3xl font-semibold">{accounts.length}{accounts.length === 50 ? '+' : ''}</p></div><div className="rounded-2xl border bg-card p-6"><p className="text-sm text-muted-foreground">Users</p><p className="mt-2 text-3xl font-semibold">{profilesResult.count ?? 0}</p></div><div className="rounded-2xl border bg-card p-6"><p className="text-sm text-muted-foreground">Subscriptions marked active</p><p className="mt-2 text-3xl font-semibold">{paid}</p></div></div>
      <section className="overflow-hidden rounded-2xl border bg-card"><div className="border-b p-5"><h2 className="text-xl font-semibold">Recent accounts</h2><p className="text-sm text-muted-foreground">Latest 50 workspaces. Plan controls will be added after payment processing.</p></div><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-muted/50 text-muted-foreground"><tr><th className="p-4">Workspace</th><th className="p-4">Plan</th><th className="p-4">Status</th><th className="p-4">Paid through</th></tr></thead><tbody>{accounts.map(account => { const subscription = subscriptionByAccount.get(account.id); return <tr key={account.id} className="border-t"><td className="p-4 font-medium">{account.name}</td><td className="p-4 capitalize">{subscription?.plan ?? 'None'}</td><td className="p-4 capitalize">{subscription?.status ?? 'No subscription'}</td><td className="p-4">{subscription?.paid_until ? new Date(subscription.paid_until).toLocaleDateString('en-IN') : '—'}</td></tr> })}</tbody></table></div></section>
      <section className="rounded-2xl border bg-card p-5"><h2 className="text-xl font-semibold">Payments and wallet</h2><p className="mt-2 text-sm text-muted-foreground">No live payment or wallet figures are shown while checkout and wallet accounting are unconnected.</p></section>
    </div>
  </main>
}
