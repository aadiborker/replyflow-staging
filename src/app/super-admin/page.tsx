import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { billingAdmin } from '@/lib/billing/server'
import { workspaceStatus } from '@/lib/billing/admin-overview'
import { WorkspaceDirectory, type WorkspaceRow } from './workspace-directory'

export const metadata: Metadata = { title: 'Super Admin', robots: { index: false, follow: false } }

const date = (value: string) => new Date(value).toLocaleDateString('en-IN')
const money = (paise: number | null) => paise == null ? '—' : `₹${(paise / 100).toLocaleString('en-IN')}`

export default async function SuperAdminPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/super-admin/login')
  const db = billingAdmin()
  const { data: admin, error: adminError } = await db.from('platform_admins').select('user_id').eq('user_id', user.id).maybeSingle()
  if (adminError || !admin) notFound()

  const [accountsResult, accountCountResult, profilesResult, paidResult, checkoutResult, auditResult] = await Promise.all([
    db.from('accounts').select('id,name,owner_user_id,created_at').order('created_at', { ascending: false }).limit(50),
    db.from('accounts').select('id', { count: 'exact', head: true }),
    db.from('profiles').select('id', { count: 'exact', head: true }),
    db.from('account_subscriptions').select('account_id', { count: 'exact', head: true }).in('status', ['active', 'past_due', 'cancelled']).gt('paid_until', new Date().toISOString()),
    db.from('billing_checkout_intents').select('account_id,item_type,item_code,state,amount_paise,created_at').order('created_at', { ascending: false }).limit(50),
    db.from('billing_audit').select('account_id,action,created_at').order('created_at', { ascending: false }).limit(12),
  ])
  const accounts = accountsResult.data ?? []
  const accountIds = accounts.map(account => account.id)
  const [subscriptionsResult, addonsResult, membersResult, whatsappResult] = accountIds.length ? await Promise.all([
    db.from('account_subscriptions').select('account_id,plan,status,paid_until').in('account_id', accountIds),
    db.from('account_addons').select('account_id,addon,quantity,paid_until').in('account_id', accountIds),
    db.from('profiles').select('account_id,user_id,full_name,email').in('account_id', accountIds),
    db.from('whatsapp_config').select('account_id,status,phone_number_id').in('account_id', accountIds),
  ]) : Array.from({ length: 4 }, () => ({ data: [], error: null }))
  const checkouts = checkoutResult.data ?? []
  const activityAccountIds = [...new Set([...checkouts.map(row => row.account_id), ...(auditResult.data ?? []).map(row => row.account_id)].filter((id): id is string => !!id))]
  const extraIds = activityAccountIds.filter(id => !accountIds.includes(id))
  const extraAccountsResult = extraIds.length ? await db.from('accounts').select('id,name').in('id', extraIds) : { data: [], error: null }
  const errors = [accountsResult, accountCountResult, profilesResult, paidResult, checkoutResult, auditResult, subscriptionsResult, addonsResult, membersResult, whatsappResult, extraAccountsResult]
  if (errors.some(result => result.error)) {
    return <main className="mx-auto max-w-5xl p-8"><h1 className="text-2xl font-semibold">Super Admin</h1><p role="alert" className="mt-4 text-red-700">Could not load platform data. Refresh to retry.</p></main>
  }

  const subscriptions = new Map((subscriptionsResult.data ?? []).map(row => [row.account_id, row]))
  const addons = addonsResult.data ?? []
  const members = membersResult.data ?? []
  const whatsapp = whatsappResult.data ?? []
  const accountNames = new Map([...accounts, ...(extraAccountsResult.data ?? [])].map(account => [account.id, account.name]))
  const rows: WorkspaceRow[] = accounts.map(account => {
    const subscription = subscriptions.get(account.id) ?? null
    const accountMembers = members.filter(member => member.account_id === account.id)
    const owner = accountMembers.find(member => member.user_id === account.owner_user_id)
    const number = whatsapp.find(config => config.account_id === account.id)
    return {
      id: account.id,
      name: account.name,
      created_at: account.created_at,
      owner_name: owner?.full_name ?? null,
      owner_email: owner?.email ?? null,
      member_count: accountMembers.length,
      whatsapp_status: number?.status ?? null,
      whatsapp_phone_id: number?.phone_number_id ?? null,
      plan: subscription?.plan ?? null,
      status: workspaceStatus(subscription),
      paid_until: subscription?.paid_until ?? null,
      addons: addons.filter(addon => addon.account_id === account.id).map(({ addon, quantity, paid_until }) => ({ addon, quantity, paid_until })),
      checkouts: checkouts.filter(checkout => checkout.account_id === account.id).slice(0, 3).map(({ item_type, item_code, state, amount_paise, created_at }) => ({ item_type, item_code, state, amount_paise, created_at })),
    }
  })
  const attentionAll = rows.filter(row => ['Expiring', 'Expired', 'Past due'].includes(row.status))
  const attention = attentionAll.slice(0, 5)
  const unfinished = checkouts.filter(checkout => checkout.state === 'ready').length

  return <main className="min-h-screen bg-[#f5f8f7] px-4 py-7 text-[#183047] sm:px-8 sm:py-10">
    <div className="mx-auto max-w-6xl space-y-7">
      <header id="overview" className="overflow-hidden rounded-3xl bg-gradient-to-r from-[#123044] to-[#176d5b] p-7 text-white sm:p-9">
        <div className="flex flex-wrap items-start justify-between gap-5"><div><p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-200">ReplyFlow · Internal</p><h1 className="mt-2 text-3xl font-semibold">Super Admin</h1><p className="mt-2 text-sm text-white/75">Workspace health and billing activity in staging.</p></div><Link href="/dashboard" className="rounded-lg border border-white/30 px-4 py-2 text-sm font-medium hover:bg-white/10">Customer dashboard ↗</Link></div>
        <nav aria-label="Super Admin sections" className="mt-7 flex flex-wrap gap-5 border-t border-white/20 pt-5 text-sm font-medium"><a href="#overview" className="hover:underline">Overview</a><a href="#workspaces" className="hover:underline">Workspaces</a><a href="#payments" className="hover:underline">Payments</a><a href="#activity" className="hover:underline">Activity</a></nav>
      </header>

      <section aria-label="Platform snapshot" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border bg-white p-5 shadow-sm"><p className="text-sm text-slate-500">Workspaces</p><p className="mt-2 text-3xl font-semibold">{accountCountResult.count ?? 0}</p><p className="mt-1 text-xs text-slate-500">Across the platform</p></div>
        <div className="rounded-2xl border bg-white p-5 shadow-sm"><p className="text-sm text-slate-500">Users</p><p className="mt-2 text-3xl font-semibold">{profilesResult.count ?? 0}</p><p className="mt-1 text-xs text-slate-500">Across the platform</p></div>
        <div className="rounded-2xl border bg-white p-5 shadow-sm"><p className="text-sm text-slate-500">Paid access now</p><p className="mt-2 text-3xl font-semibold text-emerald-700">{paidResult.count ?? 0}</p><p className="mt-1 text-xs text-slate-500">Paid-through date is in the future</p></div>
        <div className="rounded-2xl border bg-white p-5 shadow-sm"><p className="text-sm text-slate-500">Needs attention</p><p className="mt-2 text-3xl font-semibold text-amber-700">{attentionAll.length}</p><p className="mt-1 text-xs text-slate-500">Among the 50 newest workspaces</p></div>
      </section>

      <section aria-label="Needs attention" className="grid gap-4 lg:grid-cols-[1.5fr_1fr]"><div className="rounded-2xl border bg-white p-6 shadow-sm"><div className="flex items-center justify-between"><h2 className="text-lg font-semibold">Needs attention</h2><span className="text-xs text-slate-500">Recent workspaces</span></div><div className="mt-4 divide-y">{attention.map(row => <div key={row.id} className="flex items-center justify-between gap-3 py-3 text-sm"><div><p className="font-semibold">{row.name}</p><p className="mt-1 text-slate-500">{row.status} · {row.plan ?? 'No plan'}</p></div><span className="text-slate-500">{row.paid_until ? date(row.paid_until) : '—'}</span></div>)}{attention.length === 0 && <p className="py-5 text-sm text-slate-500">No expiring, expired, or past-due plans in the newest 50 workspaces.</p>}</div></div><div className="rounded-2xl border bg-white p-6 shadow-sm"><h2 className="text-lg font-semibold">Checkout follow-up</h2><p className="mt-4 text-3xl font-semibold">{unfinished}</p><p className="mt-1 text-sm text-slate-500">Unfinished Checkouts among the latest 50 records</p><p className="mt-5 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">A ready Checkout is not proof of payment. Confirm capture before granting access.</p></div></section>

      <WorkspaceDirectory rows={rows} />

      <section id="payments" className="rounded-2xl border bg-white p-6 shadow-sm"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-semibold">Recent Checkouts</h2><p className="mt-1 text-sm text-slate-500">Latest 50 checkout records · Razorpay Test Mode</p></div><span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900">Test payments only</span></div><div className="mt-5 overflow-x-auto"><table className="w-full min-w-[620px] text-left text-sm"><thead className="border-b text-xs uppercase tracking-wider text-slate-500"><tr><th scope="col" className="py-3">Workspace</th><th scope="col">Item</th><th scope="col">Amount</th><th scope="col">Status</th><th scope="col">Date</th></tr></thead><tbody>{checkouts.slice(0, 12).map((checkout, index) => <tr key={`${checkout.account_id}-${checkout.created_at}-${index}`} className="border-b last:border-0"><td className="py-3 font-medium">{accountNames.get(checkout.account_id) ?? checkout.account_id.slice(0, 8)}</td><td className="capitalize">{checkout.item_code.replaceAll('_', ' ')}</td><td>{money(checkout.amount_paise)}</td><td className="capitalize">{checkout.state}</td><td className="text-slate-500">{date(checkout.created_at)}</td></tr>)}{checkouts.length === 0 && <tr><td colSpan={5} className="py-8 text-center text-slate-500">No Checkout attempts yet.</td></tr>}</tbody></table></div></section>

      <section id="activity" className="rounded-2xl border bg-white p-6 shadow-sm"><h2 className="text-xl font-semibold">Recent billing activity</h2><p className="mt-1 text-sm text-slate-500">Latest 12 recorded audit events</p><div className="mt-4 divide-y text-sm">{(auditResult.data ?? []).map((event, index) => <div key={`${event.created_at}-${index}`} className="flex flex-wrap justify-between gap-2 py-3"><span className="font-medium">{event.action.replaceAll('_', ' ')}</span><span className="text-slate-500">{event.account_id ? accountNames.get(event.account_id) ?? event.account_id.slice(0, 8) : 'Platform'} · {date(event.created_at)}</span></div>)}{!auditResult.data?.length && <p className="py-5 text-slate-500">No billing audit events yet.</p>}</div></section>
      <p className="text-xs text-slate-500">Read-only staging view. Counts and lists use different scopes where noted; no wallet balance is shown.</p>
    </div>
  </main>
}
