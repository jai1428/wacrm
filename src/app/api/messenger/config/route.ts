// /api/messenger/config — the workspace's Facebook Page for Messenger.
//   GET    status, webhook URL and verify token (admins and owners)
//   POST   { token } connect or replace: a Page access, or a person's or
//          system user's access (we then use the Page's own access, which
//          for a system user never expires); checks it,
//          subscribes the Page to Messenger webhooks, stores it encrypted
//   PATCH  { aiReplies?, automations? } what answers Messenger chats
//   DELETE disconnect (keeps contacts and conversations)

import crypto from 'node:crypto'
import { NextResponse } from 'next/server'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { getBaseUrl } from '@/lib/http/base-url'
import { decrypt, encrypt } from '@/lib/whatsapp/encryption'
import { explainMessengerError, fetchPageProfile, fetchPageSubscriptions, resolvePageAccess, subscribePage } from '@/lib/messenger/api'
import { logMessengerActivity } from '@/lib/messenger/server'
import { explainLeadAdsError } from '@/lib/lead-ads/api'
import { debugUnifiedToken } from '@/lib/instagram/api'

export const dynamic = 'force-dynamic'

const STATUS_COLUMNS = 'page_id, name, picture_url, status, last_error, connected_at, verify_token, ai_replies, automations'

async function status(accountId: string, request: Request) {
  const db = supabaseAdmin()
  const { data } = await db.from('messenger_pages').select(STATUS_COLUMNS).eq('account_id', accountId).maybeSingle()
  let verifyToken: string | null = null
  if (data?.verify_token) {
    try {
      verifyToken = decrypt(data.verify_token as string)
    } catch {
      verifyToken = null
    }
  }
  return {
    webhookUrl: `${getBaseUrl(request)}/api/messenger/webhook`,
    page: data
      ? {
          pageId: data.page_id as string,
          name: (data.name as string | null) ?? null,
          pictureUrl: (data.picture_url as string | null) ?? null,
          status: data.status as 'connected' | 'disconnected',
          lastError: (data.last_error as string | null) ?? null,
          connectedAt: (data.connected_at as string | null) ?? null,
          aiReplies: data.ai_replies !== false,
          automations: data.automations !== false,
          verifyToken,
        }
      : null,
  }
}

/**
 * ?check=1: subscribe the Page to Messenger webhooks again and report
 * which apps Facebook has on the Page, plus when Facebook last reached
 * Metawox. Never returns the token.
 */
async function check(accountId: string) {
  const db = supabaseAdmin()
  const { data } = await db
    .from('messenger_pages')
    .select('page_id, access_token, last_webhook_at, last_error')
    .eq('account_id', accountId)
    .maybeSingle()
  if (!data) return { connected: false }
  let token: string
  try {
    token = decrypt(String(data.access_token))
  } catch {
    return { connected: true, error: 'Stored token could not be read. Replace the token.' }
  }
  const pageId = String(data.page_id)
  let resubscribe = 'ok'
  try {
    await subscribePage(token, pageId)
  } catch (err) {
    resubscribe = explainMessengerError(err)
  }
  let apps: { id: string; name: string | null; fields: string[] }[] | string
  try {
    apps = await fetchPageSubscriptions(token, pageId)
  } catch (err) {
    apps = explainMessengerError(err)
  }
  let scopes: string[] | string
  try {
    const info = await debugUnifiedToken(token)
    scopes = (info.data?.granular_scopes ?? []).map((g) => `${g.scope}:${(g.target_ids ?? []).join('|') || 'all'}`)
  } catch (err) {
    scopes = explainMessengerError(err)
  }
  return {
    connected: true,
    pageId,
    resubscribe,
    apps,
    scopes,
    lastWebhookAt: (data.last_webhook_at as string | null) ?? null,
    lastError: (data.last_error as string | null) ?? null,
  }
}

export async function GET(request: Request) {
  try {
    const ctx = await requireRole('admin')
    if (new URL(request.url).searchParams.get('check') === '1') return NextResponse.json(await check(ctx.accountId))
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

    const db = supabaseAdmin()
    const { data: current } = await db.from('messenger_pages').select('page_id').eq('account_id', ctx.accountId).maybeSingle()

    let profile
    let pageToken: string
    let sub: Awaited<ReturnType<typeof subscribePage>>
    try {
      pageToken = (await resolvePageAccess(token, (current?.page_id as string | undefined) ?? null)).token
      profile = await fetchPageProfile(pageToken)
      sub = await subscribePage(pageToken, profile.pageId)
    } catch (err) {
      return NextResponse.json({ error: 'facebook_rejected', message: explainMessengerError(err) }, { status: 400 })
    }

    const { data: taken } = await db.from('messenger_pages').select('account_id').eq('page_id', profile.pageId).maybeSingle()
    if (taken && taken.account_id !== ctx.accountId) {
      return NextResponse.json({ error: 'in_use' }, { status: 409 })
    }
    const { data: existing } = await db
      .from('messenger_pages')
      .select('verify_token')
      .eq('account_id', ctx.accountId)
      .maybeSingle()
    const row = {
      account_id: ctx.accountId,
      page_id: profile.pageId,
      name: profile.name,
      picture_url: profile.pictureUrl,
      access_token: encrypt(pageToken),
      leadgen_at: sub.leadgen ? new Date().toISOString() : null,
      leadgen_error: sub.leadgen ? null : explainLeadAdsError({ message: sub.leadgenError ?? 'permission' }).slice(0, 500),
      verify_token: (existing?.verify_token as string | undefined) ?? encrypt(crypto.randomBytes(18).toString('base64url')),
      status: 'connected',
      last_error: null,
      connected_by: ctx.userId,
      connected_at: new Date().toISOString(),
    }
    const { error } = await db.from('messenger_pages').upsert(row, { onConflict: 'account_id' })
    if (error) {
      console.error('[messenger] save failed:', error.message)
      return NextResponse.json({ error: 'save_failed' }, { status: 500 })
    }
    await logMessengerActivity(db, {
      accountId: ctx.accountId,
      actorUserId: ctx.userId,
      action: 'messenger_connected',
      pageName: profile.name,
    })
    return NextResponse.json(await status(ctx.accountId, request))
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function PATCH(request: Request) {
  try {
    const ctx = await requireRole('admin')
    const body = (await request.json().catch(() => ({}))) as { aiReplies?: unknown; automations?: unknown }
    const patch: Record<string, boolean> = {}
    if (typeof body.aiReplies === 'boolean') patch.ai_replies = body.aiReplies
    if (typeof body.automations === 'boolean') patch.automations = body.automations
    if (Object.keys(patch).length === 0) return NextResponse.json({ error: 'bad_request' }, { status: 400 })
    const { error } = await supabaseAdmin().from('messenger_pages').update(patch).eq('account_id', ctx.accountId)
    if (error) return NextResponse.json({ error: 'save_failed' }, { status: 500 })
    return NextResponse.json(await status(ctx.accountId, request))
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function DELETE(request: Request) {
  try {
    const ctx = await requireRole('admin')
    const db = supabaseAdmin()
    const { data } = await db.from('messenger_pages').select('name').eq('account_id', ctx.accountId).maybeSingle()
    if (!data) return NextResponse.json(await status(ctx.accountId, request))
    // Keep the row (and verify token) so reconnecting needs no Meta changes,
    // but drop the token so nothing can be sent with it.
    const { error } = await db
      .from('messenger_pages')
      .update({ status: 'disconnected', access_token: encrypt('-'), last_error: null })
      .eq('account_id', ctx.accountId)
    if (error) return NextResponse.json({ error: 'save_failed' }, { status: 500 })
    await logMessengerActivity(db, {
      accountId: ctx.accountId,
      actorUserId: ctx.userId,
      action: 'messenger_disconnected',
      pageName: (data.name as string | null) ?? null,
    })
    return NextResponse.json(await status(ctx.accountId, request))
  } catch (err) {
    return toErrorResponse(err)
  }
}
