import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { BRAND } from '@/lib/brand'
import { checkRateLimit, getClientIp } from '@/lib/rate-limit'
import { corsHeaders, originAllowed, publicConfig } from '@/lib/webchat/core'
import { findSession, loadWebChat } from '@/lib/webchat/server'

export function OPTIONS(request: Request) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(request.headers.get('origin')) })
}

/**
 * GET /api/webchat/:id?visitor=&session= — public. What the website
 * chat needs to draw itself, plus the visitor's own chat to restore.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const origin = request.headers.get('origin')
  const headers = corsHeaders(origin)
  const ip = getClientIp(request)
  if (!checkRateLimit(`webchat-cfg:${ip}`, { limit: 60, windowMs: 60_000 }).success) {
    return NextResponse.json({ error: 'Too many requests' }, { status: 429, headers })
  }
  const { id } = await params
  const db = supabaseAdmin()
  const s = await loadWebChat(db, id)
  if (!s || !s.enabled) return NextResponse.json({ enabled: false }, { status: 404, headers })
  if (!originAllowed(origin, s.allowed_domains)) return NextResponse.json({ enabled: false }, { status: 403, headers })

  const url = new URL(request.url)
  const session = await findSession(db, s.account_id, url.searchParams.get('visitor') ?? '', url.searchParams.get('session'))
  return NextResponse.json(
    {
      enabled: true,
      ...publicConfig(s),
      brand: BRAND.name,
      session: session
        ? { id: session.id, status: session.status, messages: session.messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, text: m.text })) }
        : null,
    },
    { headers: { ...headers, 'Cache-Control': 'no-store' } },
  )
}
