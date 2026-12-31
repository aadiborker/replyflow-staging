'use server'

import { redirect } from 'next/navigation'
import { billingAdmin } from '@/lib/billing/server'
import { createClient } from '@/lib/supabase/server'

export type SignInState = { error: string | null }

export async function signInSuperAdmin(_state: SignInState, formData: FormData): Promise<SignInState> {
  const email = formData.get('email')
  const password = formData.get('password')
  if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
    return { error: 'Enter your email and password.' }
  }

  const supabase = await createClient()
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
  if (error || !data.user) return { error: 'Could not sign in. Check your email and password.' }

  const { data: admin, error: adminError } = await billingAdmin().from('platform_admins').select('user_id').eq('user_id', data.user.id).maybeSingle()
  if (adminError || !admin) {
    await supabase.auth.signOut()
    return { error: adminError ? 'Could not verify staff access. Try again.' : 'This account does not have Super Admin access.' }
  }

  redirect('/super-admin')
}
