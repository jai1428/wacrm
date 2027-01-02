import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { duplicateQuote, reviseQuote } from '@/lib/quotes/server'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** POST /api/quotations/:id/copy — { kind: 'revise' | 'duplicate' } → a new draft. Agents and above. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('agent')
    const { id } = await params
    if (!UUID.test(id)) return NextResponse.json({ error: 'not found' }, { status: 404 })
    const body = (await request.json().catch(() => ({}))) as { kind?: unknown }
    const args = { accountId: ctx.accountId, userId: ctx.userId, id }
    const quote = body.kind === 'revise' ? await reviseQuote(ctx.supabase, args) : await duplicateQuote(ctx.supabase, args)
    if (!quote) return NextResponse.json({ error: 'This quotation can’t be copied that way.', code: 'not_allowed' }, { status: 409 })
    return NextResponse.json({ quote })
  } catch (err) {
    return toErrorResponse(err)
  }
}
