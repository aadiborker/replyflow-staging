'use client'

import { useActionState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PasswordInput } from '@/components/ui/password-input'
import { LogoMark } from '@/components/brand/logo'
import { signInSuperAdmin, type SignInState } from './actions'

const initialState: SignInState = { error: null }

export default function SuperAdminLoginPage() {
  const [state, formAction, pending] = useActionState(signInSuperAdmin, initialState)

  return <main className="flex min-h-screen items-center justify-center bg-[#f5f8f7] px-4 py-8">
    <Card className="w-full max-w-md border-[#dfe9e5] shadow-xl">
      <CardHeader className="items-center text-center">
        <LogoMark size={52} className="rounded-xl" />
        <CardTitle className="mt-3 text-2xl">Super Admin sign in</CardTitle>
        <CardDescription>For authorized ReplyFlow staff.</CardDescription>
      </CardHeader>
      <CardContent>
        <form action={formAction} className="space-y-4">
          {state.error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{state.error}</p>}
          <div className="space-y-2"><Label htmlFor="admin-email">Email</Label><Input id="admin-email" name="email" type="email" autoComplete="username" required /></div>
          <div className="space-y-2"><Label htmlFor="admin-password">Password</Label><PasswordInput id="admin-password" name="password" autoComplete="current-password" required /></div>
          <Button type="submit" disabled={pending} className="w-full">{pending ? 'Signing in…' : 'Sign in'}</Button>
        </form>
      </CardContent>
    </Card>
  </main>
}
