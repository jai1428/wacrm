// /api/instagram/config — the workspace's Instagram connection (roadmap #35).
//   GET    status, webhook URL and verify token (admins and owners)
//   POST   { token } connect or replace: checks the token with Instagram,
//          subscribes the account to message webhooks, stores it encrypted
//   DELETE disconnect (keeps contacts and conversations)

import crypto from 'node:crypto'
import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { getBaseUrl } from '@/lib/http/base-url'
import { decrypt, encrypt } from '@/lib/whatsapp/encryption'
import { explainIgError, fetchIgProfile, isInstagramLoginToken, subscribeToMessages } from '@/lib/instagram/api'
import { logInstagramActivity } from '@/lib/instagram/server'

export const dynamic = 'force-dynamic'

const STATUS_COLUMNS =
  'ig_user_id, username, name, profile_picture_url, status, last_error, token_expires_at, connected_at, verify_token'

async function status(accountId: string, request: Request) {
  const db = supabaseAdmin()
  const { data } = await db.from('instagram_accounts').select(STATUS_COLUMNS).eq('account_id', accountId).maybeSingle()
  let verifyToken: string | null = null
  if (data?.verify_token) {
    try {
      verifyToken = decrypt(data.verify_token as string)
    } catch {
      verifyToken = null
    }
  }
  return {
    webhookUrl: `${getBaseUrl(request)}/api/instagram/webhook`,
    account: data
      ? {
          igUserId: data.ig_user_id as string,
          username: (data.username as string | null) ?? null,
          name: (data.name as string | null) ?? null,
          pictureUrl: (data.profile_picture_url as string | null) ?? null,
          status: data.status as 'connected' | 'disconnected',
          lastError: (data.last_error as string | null) ?? null,
          tokenExpiresAt: (data.token_expires_at as string | null) ?? null,
          connectedAt: (data.connected_at as string | null) ?? null,
          verifyToken,
        }
      : null,
  }
}

export async function GET(request: Request) {
  try {
    const ctx = await requireRole('admin')
    return NextResponse.json(await status(ctx.accountId, request))
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole('admin')
    const body = (await request.json().catch(() => ({}))) as { token?: unknown }
    const token = typeof body.token === 'string' ? body.token.trim() : ''
    if (token.length < 20 || token.length > 1000 || /\s/.test(token)) {
      return NextResponse.json({ error: 'bad_format' }, { status: 400 })
    }

    let profile
    try {
      profile = await fetchIgProfile(token)
      await subscribeToMessages(token)
    } catch (err) {
      return NextResponse.json({ error: 'instagram_rejected', message: explainIgError(err) }, { status: 400 })
    }

    const db = supabaseAdmin()
    const { data: taken } = await db
      .from('instagram_accounts')
      .select('account_id')
      .eq('ig_user_id', profile.igUserId)
      .maybeSingle()
    if (taken && taken.account_id !== ctx.accountId) {
      return NextResponse.json({ error: 'in_use' }, { status: 409 })
    }

    const { data: existing } = await db
      .from('instagram_accounts')
      .select('verify_token')
      .eq('account_id', ctx.accountId)
      .maybeSingle()
    const now = new Date()
    const row = {
      account_id: ctx.accountId,
      ig_user_id: profile.igUserId,
      username: profile.username,
      name: profile.name,
      profile_picture_url: profile.profilePictureUrl,
      access_token: encrypt(token),
      // Long-lived Instagram Login tokens last 60 days and the daily cron
      // refreshes them. Unified Login (system-user) tokens don't expire.
      token_expires_at: isInstagramLoginToken(token) ? new Date(now.getTime() + 60 * 86_400_000).toISOString() : null,
      verify_token: (existing?.verify_token as string | undefined) ?? encrypt(crypto.randomBytes(18).toString('base64url')),
      status: 'connected',
      last_error: null,
      connected_by: ctx.userId,
      connected_at: now.toISOString(),
    }
    const { error } = await db.from('instagram_accounts').upsert(row, { onConflict: 'account_id' })
    if (error) {
      console.error('[instagram] save failed:', error.message)
      return NextResponse.json({ error: 'save_failed' }, { status: 500 })
    }
    await logInstagramActivity(db, {
      accountId: ctx.accountId,
      actorUserId: ctx.userId,
      action: 'instagram_connected',
      username: profile.username,
    })
    return NextResponse.json(await status(ctx.accountId, request))
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE(request: Request) {
  try {
    const ctx = await requireRole('admin')
    const db = supabaseAdmin()
    const { data } = await db
      .from('instagram_accounts')
      .select('username')
      .eq('account_id', ctx.accountId)
      .maybeSingle()
    if (!data) return NextResponse.json(await status(ctx.accountId, request))
    // Keep the row (and verify token) so reconnecting needs no Meta changes,
    // but drop the token so nothing can be sent or read with it.
    const { error } = await db
      .from('instagram_accounts')
      .update({ status: 'disconnected', access_token: encrypt('-'), last_error: null })
      .eq('account_id', ctx.accountId)
    if (error) return NextResponse.json({ error: 'save_failed' }, { status: 500 })
    await logInstagramActivity(db, {
      accountId: ctx.accountId,
      actorUserId: ctx.userId,
      action: 'instagram_disconnected',
      username: (data.username as string | null) ?? null,
    })
    return NextResponse.json(await status(ctx.accountId, request))
  } catch (err) {
    return toErrorResponse(err)
  }
}
