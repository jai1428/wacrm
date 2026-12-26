// /api/instagram/options — what runs on Instagram DMs (roadmap #35).
//   GET   { aiReplies, automations } (admins and owners)
//   PATCH { aiReplies?: boolean, automations?: boolean }

import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { logInstagramActivity } from '@/lib/instagram/server'

export const dynamic = 'force-dynamic'

async function read(accountId: string) {
  const { data } = await supabaseAdmin()
    .from('instagram_accounts')
    .select('username, ai_replies, automations')
    .eq('account_id', accountId)
    .maybeSingle()
  if (!data) return null
  return {
    username: (data.username as string | null) ?? null,
    aiReplies: data.ai_replies !== false,
    automations: data.automations !== false,
  }
}

export async function GET() {
  try {
    const ctx = await requireRole('admin')
    const options = await read(ctx.accountId)
    if (!options) return NextResponse.json({ error: 'not_connected' }, { status: 404 })
    const { username: _u, ...rest } = options
    void _u
    return NextResponse.json(rest)
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function PATCH(request: Request) {
  try {
    const ctx = await requireRole('admin')
    const body = (await request.json().catch(() => ({}))) as { aiReplies?: unknown; automations?: unknown }
    const update: Record<string, boolean> = {}
    if (typeof body.aiReplies === 'boolean') update.ai_replies = body.aiReplies
    if (typeof body.automations === 'boolean') update.automations = body.automations
    if (Object.keys(update).length === 0) return NextResponse.json({ error: 'nothing_to_change' }, { status: 400 })

    const before = await read(ctx.accountId)
    if (!before) return NextResponse.json({ error: 'not_connected' }, { status: 404 })
    const { error } = await supabaseAdmin().from('instagram_accounts').update(update).eq('account_id', ctx.accountId)
    if (error) return NextResponse.json({ error: 'save_failed' }, { status: 500 })

    const db = supabaseAdmin()
    if ('ai_replies' in update && update.ai_replies !== before.aiReplies) {
      await logInstagramActivity(db, {
        accountId: ctx.accountId,
        actorUserId: ctx.userId,
        action: update.ai_replies ? 'instagram_ai_on' : 'instagram_ai_off',
        username: before.username,
      })
    }
    if ('automations' in update && update.automations !== before.automations) {
      await logInstagramActivity(db, {
        accountId: ctx.accountId,
        actorUserId: ctx.userId,
        action: update.automations ? 'instagram_automations_on' : 'instagram_automations_off',
        username: before.username,
      })
    }
    const after = await read(ctx.accountId)
    return NextResponse.json({ aiReplies: after?.aiReplies ?? true, automations: after?.automations ?? true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
