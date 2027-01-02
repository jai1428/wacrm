import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { loadQuoteLogo } from '@/lib/quotes/logo'
import { loadPublicQuote } from '@/lib/quotes/server'

/** GET /api/quotes/public/:token/logo — the business logo on the customer's page. No sign-in; the link is the key. */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const db = supabaseAdmin()
  const p = await loadPublicQuote(db, token)
  if (!p || p.quote.status === 'draft') return NextResponse.json({ error: 'not found' }, { status: 404 })
  const logo = await loadQuoteLogo(db, p.accountId, p.quote.snapshot?.business.logoUrl)
  if (!logo) return NextResponse.json({ error: 'not found' }, { status: 404 })
  return new NextResponse(Buffer.from(logo.bytes), {
    headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600', 'X-Robots-Tag': 'noindex' },
  })
}
