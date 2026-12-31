import { notFound, redirect } from 'next/navigation'
import { billingAdmin } from '@/lib/billing/server'
import { createClient } from '@/lib/supabase/server'

export async function requireSuperAdmin() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/super-admin/login')
  const db = billingAdmin()
  const { data: admin, error } = await db.from('platform_admins').select('user_id').eq('user_id', user.id).maybeSingle()
  if (error || !admin) notFound()
  return db
}
