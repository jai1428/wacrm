import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { publicUrl, sendQuote } from '@/lib/quotes/server'

export const maxDuration = 60

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * POST /api/quotations/:id/send — issue the draft and send it on WhatsApp
 * (PDF + link). Agents and above. The quotation is issued even if
 * WhatsApp refuses it; the answer says so and gives the link to share.
 */
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('agent')
    const { id } = await params
    if (!UUID.test(id)) return NextResponse.json({ error: 'not found' }, { status: 404 })
    // Reads and writes are checked against the signed-in workspace; the
    // service client is needed for numbering, storage and sending.
    const result = await sendQuote(supabaseAdmin(), { accountId: ctx.accountId, userId: ctx.userId, id })
    if (!result.ok) {
      const status = result.reason === 'not_found' ? 404 : result.reason === 'failed' ? 500 : 409
      return NextResponse.json({ error: result.detail ?? result.reason, code: result.reason }, { status })
    }
    return NextResponse.json({
      quote: result.quote,
      delivered: result.delivered,
      reason: result.delivered ? null : result.reason,
      detail: result.delivered ? null : (result.detail ?? null),
      link: result.quote.publicToken ? publicUrl(result.quote.publicToken) : null,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}
