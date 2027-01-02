import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { respondToQuote } from '@/lib/quotes/server'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { clientIpFromHeaders } from '@/lib/security/ip'

/** POST /api/quotes/public/:token — the customer accepts or declines ({ action, name, note }). No sign-in. */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const limited = checkRateLimit(`quote-respond:${clientIpFromHeaders(request.headers) ?? 'unknown'}`, { limit: 10, windowMs: 10 * 60_000 })
  if (!limited.success) return rateLimitResponse(limited)
  const body = (await request.json().catch(() => ({}))) as { action?: unknown; name?: unknown; note?: unknown }
  if (body.action !== 'accept' && body.action !== 'decline') return NextResponse.json({ error: 'Choose accept or decline.' }, { status: 400 })
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : ''
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 1000) : ''
  if (body.action === 'accept' && !name) return NextResponse.json({ error: 'Enter your name to accept.', code: 'name_required' }, { status: 400 })
  const result = await respondToQuote(supabaseAdmin(), { token, action: body.action, name: name || null, note: note || null })
  if (!result.ok) return NextResponse.json({ error: result.reason, code: result.reason }, { status: result.reason === 'not_found' ? 404 : 409 })
  return NextResponse.json({ status: result.status })
}
