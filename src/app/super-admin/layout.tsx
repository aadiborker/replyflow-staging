'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Activity, Building2, CreditCard, LayoutDashboard, LogOut } from 'lucide-react'
import { LogoMark } from '@/components/brand/logo'
import { signOutSuperAdmin } from './sign-out'

const sections = [
  { href: '/super-admin', label: 'Overview', icon: LayoutDashboard },
  { href: '/super-admin/companies', label: 'Companies', icon: Building2 },
  { href: '/super-admin/billing', label: 'Billing', icon: CreditCard },
  { href: '/super-admin/activity', label: 'Activity', icon: Activity },
]

export default function SuperAdminLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const [signingOut, setSigningOut] = useState(false)
  const [signOutError, setSignOutError] = useState<string | null>(null)
  if (pathname === '/super-admin/login') return children

  async function handleSignOut() {
    setSigningOut(true)
    setSignOutError(null)
    try {
      const result = await signOutSuperAdmin()
      if (result.error) {
        setSignOutError(result.error)
        setSigningOut(false)
        return
      }
      window.location.replace('/super-admin/login')
    } catch {
      setSignOutError('Could not sign out. Try again.')
      setSigningOut(false)
    }
  }

  return <div className="min-h-screen bg-[#f5f8f7] text-[#183047] lg:flex">
    <aside className="border-b border-white/10 bg-[#102f2b] text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-60 lg:shrink-0 lg:flex-col lg:border-b-0 lg:border-r">
      <div className="flex items-center gap-3 px-5 py-5"><LogoMark size={38} className="rounded-lg" /><div><strong className="block text-base">ReplyFlow</strong><span className="text-xs text-emerald-200">Super Admin · Staging</span></div></div>
      <nav aria-label="Super Admin" className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-col lg:px-3 lg:py-5">
        {sections.map(({ href, label, icon: Icon }) => {
          const active = href === '/super-admin' ? pathname === href : pathname.startsWith(href)
          return <Link key={href} href={href} aria-current={active ? 'page' : undefined} className={`flex shrink-0 items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium transition-colors ${active ? 'bg-[#13a86a] text-white' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}><Icon size={18} aria-hidden="true" />{label}</Link>
        })}
      </nav>
      <div className="mt-auto border-t border-white/10 px-4 py-3 lg:px-5 lg:py-5"><button type="button" onClick={() => void handleSignOut()} disabled={signingOut} className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-slate-200 hover:bg-white/10 hover:text-white disabled:opacity-50"><LogOut size={18} aria-hidden="true" />{signingOut ? 'Signing out…' : 'Sign out'}</button>{signOutError && <p role="alert" className="mt-2 px-3 text-xs text-rose-200">{signOutError}</p>}<p className="hidden px-3 pt-4 text-xs text-slate-400 lg:block">Read-only operator console</p></div>
    </aside>
    <div className="min-w-0 flex-1">{children}</div>
  </div>
}
