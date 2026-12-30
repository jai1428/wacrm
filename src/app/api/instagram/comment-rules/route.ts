// /api/instagram/comment-rules — comment auto-reply rules (roadmap #35).
//   GET  list (agents and up can see them)
//   POST create (admins and owners)

import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { parseRuleInput } from '@/lib/instagram/rules'
import { logInstagramActivity } from '@/lib/instagram/server'

export const dynamic = 'force-dynamic'

const RULE_COLUMNS =
  'id, channel, name, keywords, match_type, intents, media_id, media_label, public_reply, private_reply, is_active, times_used, created_at'

export async function GET() {
  try {
    const ctx = await requireRole('agent')
    const { data, error } = await supabaseAdmin()
      .from('instagram_comment_rules')
      .select(RULE_COLUMNS)
      .eq('account_id', ctx.accountId)
      .order('created_at', { ascending: true })
    if (error) return NextResponse.json({ error: 'load_failed' }, { status: 500 })
    return NextResponse.json({ rules: data ?? [], canEdit: ctx.role === 'owner' || ctx.role === 'admin' })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole('admin')
    const parsed = parseRuleInput(await request.json().catch(() => ({})))
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })
    const db = supabaseAdmin()
    const { count } = await db
      .from('instagram_comment_rules')
      .select('id', { count: 'exact', head: true })
      .eq('account_id', ctx.accountId)
    if ((count ?? 0) >= 50) return NextResponse.json({ error: 'too_many' }, { status: 400 })
    const { data, error } = await db
      .from('instagram_comment_rules')
      .insert({ ...parsed.value, account_id: ctx.accountId, created_by: ctx.userId })
      .select(RULE_COLUMNS)
      .single()
    if (error) return NextResponse.json({ error: 'save_failed' }, { status: 500 })
    await logInstagramActivity(db, { accountId: ctx.accountId, actorUserId: ctx.userId, action: 'instagram_rule_added', username: parsed.value.name })
    return NextResponse.json({ rule: data })
  } catch (err) {
    return toErrorResponse(err)
  }
}
