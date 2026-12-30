'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'

type Reminder = { label: string; date: string; due: boolean }

export function BillingReminder() {
  const [reminder, setReminder] = useState<Reminder | null>(null)
  const [accountId, setAccountId] = useState('')
  const later = useRef<HTMLButtonElement>(null)
  const billing = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    let cancelled = false
    const refresh = () => { void fetch('/api/billing/summary').then(response => response.ok ? response.json() : null).then(data => {
      if (cancelled || !data) return
      if (!data.reminder) { setReminder(null); return }
      const key = `billing-reminder:${data.accountId}:${data.reminder.label}:${data.reminder.date}:${new Date().toISOString().slice(0, 10)}`
      if (localStorage.getItem(key) !== 'dismissed') {
        setAccountId(data.accountId)
        setReminder({ ...data.reminder, due: new Date(data.reminder.date).getTime() <= Date.now() })
      }
    }).catch(() => {}) }
    refresh()
    const timer = setInterval(refresh, 3600_000)
    return () => { cancelled = true; clearInterval(timer) }
  }, [])
  if (!reminder) return null
  function dismiss() {
    localStorage.setItem(`billing-reminder:${accountId}:${reminder!.label}:${reminder!.date}:${new Date().toISOString().slice(0, 10)}`, 'dismissed')
    setReminder(null)
  }
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="presentation">
    <div role="alertdialog" aria-modal="true" aria-labelledby="billing-reminder-title" aria-describedby="billing-reminder-description" onKeyDown={event => {
      if (event.key === 'Escape') dismiss()
      if (event.key === 'Tab' && event.shiftKey && document.activeElement === later.current) { event.preventDefault(); billing.current?.focus() }
      if (event.key === 'Tab' && !event.shiftKey && document.activeElement === billing.current) { event.preventDefault(); later.current?.focus() }
    }} className="w-full max-w-md rounded-2xl bg-background p-6 shadow-xl">
      <h2 id="billing-reminder-title" className="text-xl font-semibold">Monthly payment {reminder.due ? 'due' : 'coming up'}</h2>
      <p id="billing-reminder-description" className="mt-3 text-sm">Your {reminder.label} {reminder.due ? 'needs a new payment' : `is paid through ${new Date(reminder.date).toLocaleDateString('en-IN')}`}. Open billing to make a fresh Razorpay Checkout payment.</p>
      <div className="mt-5 flex justify-end gap-2"><button ref={later} autoFocus type="button" onClick={dismiss} className="rounded-lg border px-4 py-2">Later</button><Link ref={billing} href="/billing" onClick={dismiss} className="rounded-lg bg-primary px-4 py-2 text-primary-foreground">Open billing</Link></div>
    </div>
  </div>
}
