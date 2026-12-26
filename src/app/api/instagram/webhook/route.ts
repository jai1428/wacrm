// Instagram DMs webhook (roadmap #35).
//   GET  — Meta's subscription check: hub.verify_token must match one
//          workspace's Instagram verify token.
//   POST — message events. Signed with the Instagram app secret
//          (INSTAGRAM_APP_SECRET) or the Meta app secret.

import { NextResponse, after } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { decrypt } from '@/lib/whatsapp/encryption'
import { readCappedBody } from '@/lib/whatsapp/webhook-body'
import { parseAppSecrets, verifyMetaWebhookSignature, verifyTokenMatches } from '@/lib/whatsapp/webhook-signature'
import { parseInstagramComments, parseInstagramWebhook } from '@/lib/instagram/webhook'
import { processIgComment } from '@/lib/instagram/comments'
import { loadIgAccountByIgId, processIgEvent, type IgAccountRow } from '@/lib/instagram/server'
import { dispatchInstagramInbound } from '@/lib/instagram/inbound'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

function instagramSecrets(): string[] {
  return [...parseAppSecrets(process.env.INSTAGRAM_APP_SECRET), ...parseAppSecrets(process.env.META_APP_SECRET)]
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const mode = searchParams.get('hub.mode')
  const challenge = searchParams.get('hub.challenge')
  const token = searchParams.get('hub.verify_token')
  if (mode !== 'subscribe' || !challenge || !token) {
    return NextResponse.json({ error: 'Missing verification parameters' }, { status: 400 })
  }
  // One app-wide token (for Metawox's own Meta app), or any workspace's own.
  const appToken = process.env.INSTAGRAM_VERIFY_TOKEN
  if (appToken && verifyTokenMatches(appToken, token)) {
    return new NextResponse(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } })
  }
  const { data, error } = await supabaseAdmin().from('instagram_accounts').select('verify_token')
  if (error || !data) return NextResponse.json({ error: 'Verification failed' }, { status: 403 })
  for (const row of data) {
    if (!row.verify_token) continue
    try {
      if (verifyTokenMatches(decrypt(row.verify_token as string), token)) {
        return new NextResponse(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } })
      }
    } catch {
      // Unreadable row; keep checking the others.
    }
  }
  return NextResponse.json({ error: 'Verification failed' }, { status: 403 })
}

export async function POST(request: Request) {
  const rawBody = await readCappedBody(request)
  if (rawBody === null) return NextResponse.json({ error: 'Payload too large' }, { status: 413 })
  const secrets = instagramSecrets()
  if (secrets.length === 0) {
    console.error('[instagram] INSTAGRAM_APP_SECRET / META_APP_SECRET not set; rejecting webhook')
  }
  if (!verifyMetaWebhookSignature(rawBody, request.headers.get('x-hub-signature-256'), secrets)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }
  let body: unknown
  try {
    body = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  const events = parseInstagramWebhook(body)
  const comments = parseInstagramComments(body)
  if (events.length > 0 || comments.length > 0) {
    after(async () => {
      const db = supabaseAdmin()
      const accounts = new Map<string, IgAccountRow | null>()
      for (const ev of events) {
        try {
          if (!accounts.has(ev.accountIgId)) accounts.set(ev.accountIgId, await loadIgAccountByIgId(db, ev.accountIgId))
          const ig = accounts.get(ev.accountIgId)
          if (!ig || ig.status !== 'connected') continue
          const outcome = await processIgEvent(db, ig, ev)
          if (outcome.inbound) await dispatchInstagramInbound(db, ig, outcome.inbound)
        } catch (err) {
          console.error('[instagram] event failed:', err instanceof Error ? err.message : err)
        }
      }
      for (const ev of comments) {
        try {
          if (!accounts.has(ev.accountIgId)) accounts.set(ev.accountIgId, await loadIgAccountByIgId(db, ev.accountIgId))
          const ig = accounts.get(ev.accountIgId)
          if (!ig || ig.status !== 'connected') continue
          await processIgComment(db, ig, ev)
        } catch (err) {
          console.error('[instagram] comment failed:', err instanceof Error ? err.message : err)
        }
      }
    })
  }
  return NextResponse.json({ status: 'received' })
}
