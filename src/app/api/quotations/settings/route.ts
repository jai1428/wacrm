import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkSettings, parseSettings } from '@/lib/quotes/quotes'
import { loadSettings } from '@/lib/quotes/server'

/** GET /api/quotations/settings — everyone in the workspace. */
export async function GET() {
  try {
    const ctx = await requireRole('viewer')
    return NextResponse.json({ settings: await loadSettings(ctx.supabase, ctx.accountId) })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** PUT /api/quotations/settings — business details, numbering and defaults. Owners and admins. */
export async function PUT(request: Request) {
  try {
    const ctx = await requireRole('admin')
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const checked = checkSettings(body)
    if (!checked.ok) return NextResponse.json({ error: 'invalid', field: checked.field }, { status: 400 })
    const { data, error } = await ctx.supabase
      .from('quote_settings')
      .upsert({ account_id: ctx.accountId, ...checked.row, updated_by: ctx.userId, updated_at: new Date().toISOString() }, { onConflict: 'account_id' })
      .select('*')
      .single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ settings: parseSettings(data) })
  } catch (err) {
    return toErrorResponse(err)
  }
}
