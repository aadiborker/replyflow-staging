'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Activity, Building2, CreditCard, LayoutDashboard } from 'lucide-react'
import { LogoMark } from '@/components/brand/logo'

const sections = [
  { href: '/super-admin', label: 'Overview', icon: LayoutDashboard },
  { href: '/super-admin/companies', label: 'Companies', icon: Building2 },
  { href: '/super-admin/billing', label: 'Billing', icon: CreditCard },
  { href: '/super-admin/activity', label: 'Activity', icon: Activity },
]

export default function SuperAdminLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  if (pathname === '/super-admin/login') return children

  return <div className="min-h-screen bg-[#f5f8f7] text-[#183047] lg:flex">
    <aside className="border-b border-white/10 bg-[#102f2b] text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-60 lg:shrink-0 lg:flex-col lg:border-b-0 lg:border-r">
      <div className="flex items-center gap-3 px-5 py-5"><LogoMark size={38} className="rounded-lg" /><div><strong className="block text-base">ReplyFlow</strong><span className="text-xs text-emerald-200">Super Admin · Staging</span></div></div>
      <nav aria-label="Super Admin" className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-col lg:px-3 lg:py-5">
        {sections.map(({ href, label, icon: Icon }) => {
          const active = href === '/super-admin' ? pathname === href : pathname.startsWith(href)
          return <Link key={href} href={href} aria-current={active ? 'page' : undefined} className={`flex shrink-0 items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium transition-colors ${active ? 'bg-[#13a86a] text-white' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}><Icon size={18} aria-hidden="true" />{label}</Link>
        })}
      </nav>
      <div className="mt-auto hidden border-t border-white/10 px-6 py-5 text-xs text-slate-400 lg:block">Read-only operator console</div>
    </aside>
    <div className="min-w-0 flex-1">{children}</div>
  </div>
}
