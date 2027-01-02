import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { currentBusiness, loadQuote, pdfFileName, quoteFont, quotePdf } from '@/lib/quotes/server'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** GET /api/quotations/:id/pdf — the quotation as a PDF (drafts too, as a preview). Everyone in the workspace. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('viewer')
    const { id } = await params
    if (!UUID.test(id)) return NextResponse.json({ error: 'not found' }, { status: 404 })
    const quote = await loadQuote(ctx.supabase, ctx.accountId, id)
    if (!quote) return NextResponse.json({ error: 'not found' }, { status: 404 })
    const business = quote.snapshot ? undefined : await currentBusiness(ctx.supabase, ctx.accountId)
    const pdf = quotePdf(quote, await quoteFont(), business)
    return new NextResponse(Buffer.from(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${pdfFileName(quote)}"`,
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
