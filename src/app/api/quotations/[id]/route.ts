import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { workspaceCurrency } from '@/lib/catalog/server'
import { QUOTE_COLUMNS, checkQuote, draftRow, parseQuote } from '@/lib/quotes/quotes'
import { loadSettings } from '@/lib/quotes/server'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** PATCH /api/quotations/:id — save a draft. Agents and above. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('agent')
    const { id } = await params
    if (!UUID.test(id)) return NextResponse.json({ error: 'not found' }, { status: 404 })
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const [currency, settings] = await Promise.all([workspaceCurrency(ctx.supabase, ctx.accountId), loadSettings(ctx.supabase, ctx.accountId)])
    const checked = checkQuote(body, { currency, taxMode: settings.taxMode })
    if (!checked.ok) return NextResponse.json({ error: 'invalid', errors: checked.errors }, { status: 400 })
    const { data, error } = await ctx.supabase
      .from('quotations')
      .update(draftRow(checked.draft))
      .eq('id', id)
      .eq('account_id', ctx.accountId)
      .eq('status', 'draft')
      .select(QUOTE_COLUMNS)
      .maybeSingle()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    if (!data) return NextResponse.json({ error: 'Only drafts can be changed. Make a revision instead.', code: 'not_draft' }, { status: 409 })
    return NextResponse.json({ quote: parseQuote(data) })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** DELETE /api/quotations/:id — owners and admins any; agents their own drafts (RLS decides). */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('agent')
    const { id } = await params
    if (!UUID.test(id)) return NextResponse.json({ error: 'not found' }, { status: 404 })
    const { error, count } = await ctx.supabase.from('quotations').delete({ count: 'exact' }).eq('id', id).eq('account_id', ctx.accountId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    if (!count) return NextResponse.json({ error: 'not found', code: 'not_allowed' }, { status: 404 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
