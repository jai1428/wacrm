import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { workspaceCurrency } from '@/lib/catalog/server'
import { QUOTE_COLUMNS, checkQuote, draftRow, parseQuote } from '@/lib/quotes/quotes'
import { loadSettings } from '@/lib/quotes/server'

/** POST /api/quotations — save a new draft quotation. Agents and above. */
export async function POST(request: Request) {
  try {
    const ctx = await requireRole('agent')
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const [currency, settings] = await Promise.all([workspaceCurrency(ctx.supabase, ctx.accountId), loadSettings(ctx.supabase, ctx.accountId)])
    const checked = checkQuote(body, { currency, taxMode: settings.taxMode })
    if (!checked.ok) return NextResponse.json({ error: 'invalid', errors: checked.errors }, { status: 400 })
    const { data, error } = await ctx.supabase
      .from('quotations')
      .insert({ ...draftRow(checked.draft), account_id: ctx.accountId, created_by: ctx.userId, notes: checked.draft.notes ?? settings.notes, terms: checked.draft.terms ?? settings.terms })
      .select(QUOTE_COLUMNS)
      .single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ quote: parseQuote(data) })
  } catch (err) {
    return toErrorResponse(err)
  }
}
