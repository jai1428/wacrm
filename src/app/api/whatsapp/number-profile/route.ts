// /api/whatsapp/number-profile — the connected number's profile and
// business username (roadmap #39). Admins and owners.
//
//   GET                          display name + approval, quality, blue tick,
//                                username, Meta's reserved suggestions
//   POST { username }            claim or change the username
//   DELETE                       remove the username

import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { loadWaConnection } from '@/lib/calls/meta'
import {
  deleteUsername,
  explainNumberError,
  getNumberProfile,
  getUsernameSuggestions,
  setUsername,
  validUsername,
} from '@/lib/whatsapp/number-tools'

export const dynamic = 'force-dynamic'

async function connection(accountId: string) {
  const conn = await loadWaConnection(supabaseAdmin(), accountId)
  return conn ? { phoneNumberId: conn.phoneNumberId, token: conn.token } : null
}

async function log(accountId: string, userId: string, action: string, label: string) {
  await supabaseAdmin().from('activity_log').insert({
    account_id: accountId,
    actor_user_id: userId,
    action,
    entity_type: 'whatsapp',
    entity_label: label,
    details: {},
  })
}

export async function GET() {
  try {
    const ctx = await requireRole('admin')
    const conn = await connection(ctx.accountId)
    if (!conn) return NextResponse.json({ connected: false })
    try {
      const profile = await getNumberProfile(conn)
      const suggestions = profile.username ? [] : await getUsernameSuggestions(conn).catch(() => [])
      return NextResponse.json({ connected: true, profile, suggestions })
    } catch (err) {
      return NextResponse.json({ connected: true, error: explainNumberError(err) })
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole('admin')
    const body = (await request.json().catch(() => ({}))) as { username?: unknown }
    const username = typeof body.username === 'string' ? validUsername(body.username) : null
    if (!username) return NextResponse.json({ error: 'invalid_username' }, { status: 400 })
    const conn = await connection(ctx.accountId)
    if (!conn) return NextResponse.json({ error: 'not_connected' }, { status: 400 })
    try {
      const result = await setUsername(conn, username)
      await log(ctx.accountId, ctx.userId, 'username_set', `@${result.username}`)
      return NextResponse.json(result)
    } catch (err) {
      return NextResponse.json({ error: 'whatsapp_rejected', message: explainNumberError(err) }, { status: 400 })
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE() {
  try {
    const ctx = await requireRole('admin')
    const conn = await connection(ctx.accountId)
    if (!conn) return NextResponse.json({ error: 'not_connected' }, { status: 400 })
    try {
      await deleteUsername(conn)
      await log(ctx.accountId, ctx.userId, 'username_removed', 'WhatsApp username')
      return NextResponse.json({ ok: true })
    } catch (err) {
      return NextResponse.json({ error: 'whatsapp_rejected', message: explainNumberError(err) }, { status: 400 })
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}
