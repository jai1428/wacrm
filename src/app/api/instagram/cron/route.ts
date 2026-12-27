// Daily Instagram token refresh (roadmap #35, migration 100 schedules it).
// Long-lived Instagram tokens last 60 days and can be refreshed once they
// are a day old; we refresh any that expire within 30 days. A token that
// Instagram refuses marks the connection as needing a reconnect.

import { NextResponse } from 'next/server'

import { authorizeCron } from '@/lib/cron/auth'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { decrypt, encrypt } from '@/lib/whatsapp/encryption'
import { InstagramApiError, isInstagramLoginToken, refreshLongLivedToken } from '@/lib/instagram/api'
import { logInstagramActivity } from '@/lib/instagram/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET(request: Request) {
  const db = supabaseAdmin()
  const auth = await authorizeCron(request, db)
  if (auth === 'unconfigured') return NextResponse.json({ error: 'cron not configured' }, { status: 503 })
  if (auth !== 'ok') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const soon = new Date(Date.now() + 30 * 86_400_000).toISOString()
  const dayAgo = new Date(Date.now() - 86_400_000).toISOString()
  const { data, error } = await db
    .from('instagram_accounts')
    .select('id, account_id, username, access_token, token_expires_at, updated_at')
    .eq('status', 'connected')
    .lt('token_expires_at', soon)
    .lt('updated_at', dayAgo)
    .limit(200)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  let refreshed = 0
  let expired = 0
  for (const row of data ?? []) {
    let token: string
    try {
      token = decrypt(row.access_token as string)
    } catch {
      continue
    }
    // Unified Login tokens never expire and can't be refreshed.
    if (!isInstagramLoginToken(token)) continue
    try {
      const next = await refreshLongLivedToken(token)
      await db
        .from('instagram_accounts')
        .update({ access_token: encrypt(next.token), token_expires_at: next.expiresAt, last_error: null })
        .eq('id', row.id)
      refreshed++
    } catch (err) {
      const message = err instanceof Error ? err.message : 'refresh failed'
      const dead =
        (err instanceof InstagramApiError && err.code === 190) ||
        new Date(row.token_expires_at as string).getTime() < Date.now()
      await db
        .from('instagram_accounts')
        .update(dead ? { status: 'disconnected', last_error: message.slice(0, 300) } : { last_error: message.slice(0, 300) })
        .eq('id', row.id)
      if (dead) {
        expired++
        await logInstagramActivity(db, {
          accountId: row.account_id as string,
          actorUserId: null,
          action: 'instagram_expired',
          username: (row.username as string | null) ?? null,
        })
      }
    }
  }
  return NextResponse.json({ checked: data?.length ?? 0, refreshed, expired })
}
