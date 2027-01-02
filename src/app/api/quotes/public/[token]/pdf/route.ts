import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { loadQuoteLogo } from '@/lib/quotes/logo'
import { loadPublicQuote, pdfFileName, quoteFont, quotePdf } from '@/lib/quotes/server'

/** GET /api/quotes/public/:token/pdf — the customer downloads the quotation. No sign-in; the link is the key. */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const db = supabaseAdmin()
  const p = await loadPublicQuote(db, token)
  if (!p || p.quote.status === 'draft') return NextResponse.json({ error: 'not found' }, { status: 404 })
  const logo = await loadQuoteLogo(db, p.accountId, p.quote.snapshot?.business.logoUrl)
  const pdf = quotePdf(p.quote, await quoteFont(), undefined, logo)
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${pdfFileName(p.quote)}"`,
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex',
    },
  })
}
