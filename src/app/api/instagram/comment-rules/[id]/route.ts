// /api/instagram/comment-rules/[id] — change or delete a rule (admins and owners).

import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { parseRuleInput } from '@/lib/instagram/rules'
import { logInstagramActivity } from '@/lib/instagram/server'

export const dynamic = 'force-dynamic'

const RULE_COLUMNS = 'id, channel, name, keywords, match_type, intents, media_id, media_label, public_reply, private_reply, is_active, times_used, created_at'

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('admin')
    const { id } = await params
    const parsed = parseRuleInput(await request.json().catch(() => ({})))
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
    const db = supabaseAdmin()
    const { data, error } = await db
      .from('instagram_comment_rules')
      .update(parsed.value)
      .eq('id', id)
      .eq('account_id', ctx.accountId)
      .select(RULE_COLUMNS)
      .maybeSingle()
    if (error) return NextResponse.json({ error: 'save_failed' }, { status: 500 })
    if (!data) return NextResponse.json({ error: 'not_found' }, { status: 404 })
    await logInstagramActivity(db, { accountId: ctx.accountId, actorUserId: ctx.userId, action: 'instagram_rule_changed', username: parsed.value.name })
    return NextResponse.json({ rule: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireRole('admin')
    const { id } = await params
    const db = supabaseAdmin()
    const { data } = await db
      .from('instagram_comment_rules')
      .delete()
      .eq('id', id)
      .eq('account_id', ctx.accountId)
      .select('name')
      .maybeSingle()
    if (!data) return NextResponse.json({ error: 'not_found' }, { status: 404 })
    await logInstagramActivity(db, { accountId: ctx.accountId, actorUserId: ctx.userId, action: 'instagram_rule_removed', username: data.name as string })
    return NextResponse.json({ ok: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
