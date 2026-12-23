import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { isPreviewBot, SLUG_PATTERN, waMeUrl } from '@/lib/wa-links'

export const dynamic = 'force-dynamic'

function notFound() {
  return new NextResponse(
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Link not found</title><body style="font-family:system-ui,sans-serif;padding:48px 24px;max-width:480px;margin:auto;color:#1f2937"><h1 style="font-size:20px">This link isn\'t active</h1><p>It may have been removed or mistyped. Ask the business for a new link.</p></body>',
    { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } },
  )
}

/**
 * GET /l/<slug>: a workspace's WhatsApp short link. Counts the open
 * (unless a link-preview bot fetched it) and sends the visitor to
 * WhatsApp with the message typed in.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug: raw } = await params
  const slug = decodeURIComponent(raw ?? '').toLowerCase()
  if (!SLUG_PATTERN.test(slug)) return notFound()

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) return notFound()

  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data, error } = await db.rpc('wa_link_open', {
    p_slug: slug,
    p_count: !isPreviewBot(request.headers.get('user-agent')),
  })
  if (error) {
    console.error('[l/slug] lookup failed:', error.message)
    return notFound()
  }
  const row = Array.isArray(data) ? data[0] : data
  if (!row?.phone) return notFound()

  return NextResponse.redirect(waMeUrl(row.phone, row.message), {
    status: 302,
    headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  })
}
