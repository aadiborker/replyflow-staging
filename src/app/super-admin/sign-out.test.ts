import { expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ createClient: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: mocks.createClient }))

import { signOutSuperAdmin } from './sign-out'

it('ends the Supabase session before sending staff to login', async () => {
  const signOut = vi.fn().mockResolvedValue({ error: null })
  mocks.createClient.mockResolvedValue({ auth: { signOut } })
  expect(await signOutSuperAdmin()).toEqual({ error: null })
  expect(signOut).toHaveBeenCalledOnce()
})
