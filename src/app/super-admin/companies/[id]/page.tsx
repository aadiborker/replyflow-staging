import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireSuperAdmin } from '@/lib/billing/admin-access'
import { workspaceStatus } from '@/lib/billing/admin-overview'
import { billingHistory } from '@/lib/billing/history'
import { CompanyTabs } from './company-tabs'

export default async function CompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const db = await requireSuperAdmin()
  const { id } = await params
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(id)) notFound()
  const account = await db.from('accounts').select('id,name,owner_user_id,created_at').eq('id', id).maybeSingle()
  const company = account.data
  if (account.error || !company) notFound()

  const [members, subscription, addons, whatsapp, checkouts, activity] = await Promise.all([
    db.from('profiles').select('user_id,full_name,email,account_role').eq('account_id', id),
    db.from('account_subscriptions').select('plan,status,paid_until,billing_interval').eq('account_id', id).maybeSingle(),
    db.from('account_addons').select('addon,quantity,paid_until').eq('account_id', id),
    db.from('whatsapp_config').select('status,phone_number_id,connected_at').eq('account_id', id).maybeSingle(),
    db.from('billing_checkout_intents').select('id,account_id,item_code,state,amount_paise,created_at').eq('account_id', id).order('created_at', { ascending: false }).limit(20),
    db.from('billing_audit').select('id,account_id,action,created_at').eq('account_id', id).order('created_at', { ascending: false }).limit(20),
  ])
  if ([members, subscription, addons, whatsapp, checkouts, activity].some(result => result.error)) return <main className="p-8"><h1 className="text-2xl font-semibold">Company details</h1><p role="alert" className="mt-4 text-red-700">Could not load company details. Refresh to retry.</p></main>

  const owner = (members.data ?? []).find(member => member.user_id === company.owner_user_id)
  return <main className="mx-auto max-w-6xl space-y-6 px-4 py-7 sm:px-8 sm:py-10">
    <Link href="/super-admin/companies" className="text-sm font-semibold text-emerald-700 hover:underline">← Companies</Link>
    <header className="rounded-2xl border bg-white p-6 shadow-sm"><p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-700">Company record · Read-only</p><div className="mt-2 flex flex-wrap items-center justify-between gap-3"><h1 className="text-3xl font-semibold">{company.name}</h1><span className="rounded-full bg-emerald-50 px-3 py-1 text-sm font-semibold text-emerald-800">{workspaceStatus(subscription.data)}</span></div><p className="mt-2 font-mono text-xs text-slate-400">{company.id}</p><div className="mt-5 grid gap-4 border-t pt-5 text-sm sm:grid-cols-3"><div><p className="text-slate-500">Owner</p><p className="mt-1 font-semibold">{owner?.full_name ?? 'Unknown'}</p><p className="break-all text-slate-500">{owner?.email ?? 'No email recorded'}</p></div><div><p className="text-slate-500">Team</p><p className="mt-1 font-semibold">{members.data?.length ?? 0} members</p></div><div><p className="text-slate-500">Joined</p><p className="mt-1 font-semibold">{new Date(company.created_at).toLocaleDateString('en-IN')}</p></div></div></header>
    <CompanyTabs subscription={subscription.data} addons={addons.data ?? []} members={members.data ?? []} whatsapp={whatsapp.data} checkouts={checkouts.data ?? []} activity={billingHistory(checkouts.data ?? [], activity.data ?? [], 20)} />
  </main>
}
