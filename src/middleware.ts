import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { canUsePaidFeature, featureForApiMutation } from '@/lib/billing/access'
import type { Addon, Plan } from '@/lib/billing/catalog'

/** Routes that never need a Supabase session (marketing / legal). */
const PUBLIC_PATHS = new Set(['/', '/privacy'])

/** SEO infrastructure routes served by Next file conventions. */
const SEO_PATHS = new Set([
  '/sitemap.xml',
  '/robots.txt',
  '/manifest.webmanifest',
  '/opengraph-image',
  '/twitter-image',
])

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.has(pathname) || SEO_PATHS.has(pathname) || pathname === '/icon'
}

const PROTECTED_PATHS = [
  '/dashboard',
  '/inbox',
  '/contacts',
  '/pipelines',
  '/broadcasts',
  '/automations',
  '/settings',
  '/billing',
  '/super-admin',
  '/reports',
]

function isProtectedPath(pathname: string): boolean {
  if (pathname === '/super-admin/login') return false
  return PROTECTED_PATHS.some((path) => pathname.startsWith(path))
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl

  // Landing / legal pages must work without Supabase env credentials.
  if (isPublicPath(pathname)) {
    return NextResponse.next()
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  // Without public Supabase credentials, skip auth entirely so local work on
  // public pages isn't blocked. App routes still redirect to login.
  if (!supabaseUrl || !supabaseAnonKey) {
    if (isProtectedPath(pathname)) {
      const url = request.nextUrl.clone()
      url.pathname = '/login'
      return NextResponse.redirect(url)
    }

    if (
      pathname.startsWith('/api/whatsapp/') &&
      !pathname.includes('/webhook')
    ) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    return NextResponse.next()
  }

  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    supabaseUrl,
    supabaseAnonKey,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const { data: { user } } = await supabase.auth.getUser()

  // getUser() transparently refreshes an expired access token, which
  // ROTATES the refresh token and writes the new cookies onto
  // `supabaseResponse` via setAll() above. Any response we return in
  // place of `supabaseResponse` (every redirect / JSON branch below)
  // is a fresh object that does NOT carry those Set-Cookie headers, so
  // the rotated token never reaches the browser. The next request then
  // replays the old, now-consumed refresh token, the refresh fails, and
  // the session wedges — the user gets a broken reload after idling and
  // can only recover by manually clearing cookies (issue #288). Copy the
  // refreshed cookies onto whatever response we hand back to fix that.
  const withRefreshedCookies = <T extends NextResponse>(response: T): T => {
    supabaseResponse.cookies.getAll().forEach((cookie) => {
      response.cookies.set(cookie)
    })
    return response
  }

  // Auth pages - redirect to dashboard if already logged in.
  // Exception: when an invite token is in the query string we
  // send the already-signed-in user to /join/<token> instead so
  // they can accept the invitation in one click. Without this,
  // a forwarded invite link to someone who's already signed in
  // would silently drop them on /dashboard.
  if (user && (
    request.nextUrl.pathname === '/login' ||
    request.nextUrl.pathname === '/signup' ||
    request.nextUrl.pathname === '/forgot-password'
  )) {
    const url = request.nextUrl.clone()
    const inviteToken = request.nextUrl.searchParams.get('invite')
    if (
      inviteToken &&
      (request.nextUrl.pathname === '/login' ||
        request.nextUrl.pathname === '/signup')
    ) {
      url.pathname = `/join/${encodeURIComponent(inviteToken)}`
      url.search = ''
    } else {
      url.pathname = '/dashboard'
      url.search = ''
    }
    return withRefreshedCookies(NextResponse.redirect(url))
  }

  // Protected pages - redirect to login if not authenticated
  if (!user && isProtectedPath(request.nextUrl.pathname)) {
    const url = request.nextUrl.clone()
    url.pathname = request.nextUrl.pathname.startsWith('/super-admin') ? '/super-admin/login' : '/login'
    return withRefreshedCookies(NextResponse.redirect(url))
  }

  // API routes that need auth (not webhooks)
  if (!user && request.nextUrl.pathname.startsWith('/api/whatsapp/') &&
      !request.nextUrl.pathname.includes('/webhook')) {
    return withRefreshedCookies(
      NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    )
  }

  // Staging plan gate for customer-initiated advanced-feature mutations.
  // shortcut: background jobs and direct database writes need their own gates before launch.
  const feature = featureForApiMutation(request.nextUrl.pathname, request.method)
  if (user && feature) {
    const { data: profile, error: profileError } = await supabase.from('profiles').select('account_id').eq('user_id', user.id).maybeSingle()
    if (profileError || !profile?.account_id) return withRefreshedCookies(NextResponse.json({ error: 'Could not verify account' }, { status: 403 }))
    const [sub, addonRows] = await Promise.all([
      supabase.from('account_subscriptions').select('plan,status,paid_until').eq('account_id', profile.account_id).maybeSingle(),
      supabase.from('account_addons').select('addon,quantity,paid_until').eq('account_id', profile.account_id),
    ])
    if (sub.error || addonRows.error) return withRefreshedCookies(NextResponse.json({ error: 'Could not verify subscription' }, { status: 503 }))
    const subscription = sub.data as { plan: Plan; status: 'active' | 'past_due' | 'cancelled' | 'expired'; paid_until: string | null } | null
    const addons = (addonRows.data ?? []) as { addon: Addon; quantity: number; paid_until: string }[]
    if (!canUsePaidFeature(feature, subscription, addons)) return withRefreshedCookies(NextResponse.json({ error: 'Feature locked by subscription', code: 'PLAN_LOCKED' }, { status: 403 }))
  }

  return supabaseResponse
}

export const config = {
  matcher: [
    '/((?!replyflow-push[.]js|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
