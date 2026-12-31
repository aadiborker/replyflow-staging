'use server'

import { createClient } from '@/lib/supabase/server'

export async function signOutSuperAdmin() {
  const supabase = await createClient()
  const { error } = await supabase.auth.signOut()
  return { error: error ? 'Could not sign out. Try again.' : null }
}
