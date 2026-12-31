'use client'

import { useState, type FormEvent } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { PasswordInput } from '@/components/ui/password-input'
import { LogoMark } from '@/components/brand/logo'

export default function SuperAdminLoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setLoading(true)
    setError(null)
    const result = await createClient().auth.signInWithPassword({ email, password })
    if (result.error) {
      setError('Could not sign in. Check your email and password.')
      setLoading(false)
      return
    }
    // A full navigation carries the new Supabase session to the server-side admin check.
    window.location.href = '/super-admin'
  }

  return <main className="flex min-h-screen items-center justify-center bg-[#f5f8f7] px-4 py-8">
    <Card className="w-full max-w-md border-[#dfe9e5] shadow-xl">
      <CardHeader className="items-center text-center">
        <LogoMark size={52} className="rounded-xl" />
        <CardTitle className="mt-3 text-2xl">Super Admin sign in</CardTitle>
        <CardDescription>For authorized ReplyFlow staff.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          <div className="space-y-2"><Label htmlFor="admin-email">Email</Label><Input id="admin-email" type="email" autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} required /></div>
          <div className="space-y-2"><Label htmlFor="admin-password">Password</Label><PasswordInput id="admin-password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required /></div>
          <Button type="submit" disabled={loading} className="w-full">{loading ? 'Signing in…' : 'Sign in'}</Button>
        </form>
      </CardContent>
    </Card>
  </main>
}
