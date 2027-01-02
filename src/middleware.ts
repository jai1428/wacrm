import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { decideGate, GATE_PATHS, isUngatedApi, parsePolicy, type GateDecision } from '@/lib/security/gate'
import { clientIpFromHeaders } from '@/lib/security/ip'

type GateClient = {
  auth: { mfa?: { getAuthenticatorAssuranceLevel?: () => Promise<{ data: { currentLevel: string | null; nextLevel: string | null } | null }> } }
  rpc?: (fn: string) => PromiseLike<{ data: unknown; error: unknown }>
}

/** Fails open on lookup errors: the database refuses aal1 sessions itself when 2-step is required. */
async function gateFor(client: unknown, request: NextRequest): Promise<GateDecision> {
  const supabase = client as GateClient
  try {
    const aalRes = await supabase.auth.mfa?.getAuthenticatorAssuranceLevel?.()
    const policyRes = supabase.rpc ? await supabase.rpc('my_security_policy') : null
    return decideGate({
      aal: aalRes?.data ?? null,
      policy: policyRes && !policyRes.error ? parsePolicy(policyRes.data) : null,
      ip: clientIpFromHeaders(request.headers),
    })
  } catch {
    return 'ok'
  }
}

export async function middleware(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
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
  // Every top-level route under src/app/(dashboard)/ belongs here —
  // middleware.test.ts reads that directory and fails on a missing one.
  const protectedPaths = ['/dashboard', '/inbox', '/contacts', '/companies', '/ads', '/links', '/templates', '/wallet', '/forms', '/connections', '/help', '/pipelines', '/products', '/quotes', '/broadcasts', '/automations', '/flows', '/agents', '/notifications', '/settings', '/partner', '/insights', '/reports']
  if (!user && protectedPaths.some(path => request.nextUrl.pathname.startsWith(path))) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    return withRefreshedCookies(NextResponse.redirect(url))
  }

  // Security gate (roadmap #38): 2-step verification and allowed IPs.
  // Runs for signed-in people on app pages and app API routes.
  const pathname = request.nextUrl.pathname
  const isGatedPage = protectedPaths.some(path => pathname.startsWith(path))
  const isGatedApi = pathname.startsWith('/api/') && !isUngatedApi(pathname)
  if (user && (isGatedPage || isGatedApi)) {
    const decision = await gateFor(supabase, request)
    if (decision !== 'ok') {
      if (isGatedApi) {
        const error = decision === 'blocked' ? 'ip_not_allowed' : 'two_step_required'
        return withRefreshedCookies(NextResponse.json({ error }, { status: 403 }))
      }
      const url = request.nextUrl.clone()
      url.pathname = GATE_PATHS[decision]
      url.search = ''
      if (decision === 'verify') url.searchParams.set('next', pathname)
      return withRefreshedCookies(NextResponse.redirect(url))
    }
  }

  // API routes that need auth (not webhooks)
  if (!user && request.nextUrl.pathname.startsWith('/api/whatsapp/') &&
      !request.nextUrl.pathname.includes('/webhook')) {
    return withRefreshedCookies(
      NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    )
  }

  return supabaseResponse
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|widget\\.js$|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
