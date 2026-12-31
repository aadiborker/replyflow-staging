import type { Metadata } from 'next'
import { requireSuperAdmin } from '@/lib/billing/admin-access'
import { workspaceStatus } from '@/lib/billing/admin-overview'
import { WorkspaceDirectory, type WorkspaceRow } from '../workspace-directory'

export const metadata: Metadata = { title: 'Companies · Super Admin', robots: { index: false, follow: false } }

export default async function CompaniesPage() {
  const db = await requireSuperAdmin()
  const accounts = await db.from('accounts').select('id,name,owner_user_id,created_at').order('created_at', { ascending: false }).limit(50)
  const ids = (accounts.data ?? []).map(account => account.id)
  const [members, subscriptions, whatsapp] = ids.length ? await Promise.all([
    db.from('profiles').select('account_id,user_id,full_name,email').in('account_id', ids),
    db.from('account_subscriptions').select('account_id,plan,status,paid_until').in('account_id', ids),
    db.from('whatsapp_config').select('account_id,status').in('account_id', ids),
  ]) : Array.from({ length: 3 }, () => ({ data: [], error: null }))
  if ([accounts, members, subscriptions, whatsapp].some(result => result.error)) return <main className="p-8"><h1 className="text-2xl font-semibold">Companies</h1><p role="alert" className="mt-4 text-red-700">Could not load companies. Refresh to retry.</p></main>

  const plans = new Map((subscriptions.data ?? []).map(row => [row.account_id, row]))
  const rows: WorkspaceRow[] = (accounts.data ?? []).map(account => {
    const team = (members.data ?? []).filter(member => member.account_id === account.id)
    const owner = team.find(member => member.user_id === account.owner_user_id)
    const plan = plans.get(account.id) ?? null
    return { id: account.id, name: account.name, owner_name: owner?.full_name ?? null, owner_email: owner?.email ?? null, member_count: team.length, whatsapp_status: (whatsapp.data ?? []).find(row => row.account_id === account.id)?.status ?? null, plan: plan?.plan ?? null, status: workspaceStatus(plan), paid_until: plan?.paid_until ?? null }
  })

  return <main className="mx-auto max-w-6xl space-y-6 px-4 py-7 sm:px-8 sm:py-10"><header><p className="text-xs font-bold uppercase tracking-[0.2em] text-emerald-700">Workspaces</p><h1 className="mt-2 text-3xl font-semibold">Companies</h1><p className="mt-2 text-sm text-slate-500">See who owns each workspace, its connection, and its current plan.</p></header><WorkspaceDirectory rows={rows} /></main>
}
