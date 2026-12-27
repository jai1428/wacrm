// Facebook Messenger webhook (Page events).
//   GET  — Meta's subscription check: hub.verify_token must match one
//          workspace's Messenger verify token.
//   POST — Messenger events, signed with the Meta app secret.

import { NextResponse, after } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { decrypt } from '@/lib/whatsapp/encryption'
import { readCappedBody } from '@/lib/whatsapp/webhook-body'
import { parseAppSecrets, verifyMetaWebhookSignature, verifyTokenMatches } from '@/lib/whatsapp/webhook-signature'
import { parseMessengerWebhook } from '@/lib/messenger/webhook'
import { loadPageByPageId, processMessengerEvent, type MessengerPageRow } from '@/lib/messenger/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const mode = searchParams.get('hub.mode')
  const challenge = searchParams.get('hub.challenge')
  const token = searchParams.get('hub.verify_token')
  if (mode !== 'subscribe' || !challenge || !token) {
    return NextResponse.json({ error: 'Missing verification parameters' }, { status: 400 })
  }
  // One app-wide token (for Metawox's own Meta app), or any workspace's own.
  const appToken = process.env.MESSENGER_VERIFY_TOKEN
  if (appToken && verifyTokenMatches(appToken, token)) {
    return new NextResponse(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } })
  }
  const { data, error } = await supabaseAdmin().from('messenger_pages').select('verify_token')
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
  const secrets = parseAppSecrets(process.env.META_APP_SECRET)
  if (secrets.length === 0) {
    console.error('[messenger] META_APP_SECRET not set; rejecting webhook')
    return NextResponse.json({ error: 'Not configured' }, { status: 500 })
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
  const events = parseMessengerWebhook(body)
  if (events.length > 0) {
    after(async () => {
      const db = supabaseAdmin()
      const pages = new Map<string, MessengerPageRow | null>()
      for (const ev of events) {
        try {
          if (!pages.has(ev.pageId)) pages.set(ev.pageId, await loadPageByPageId(db, ev.pageId))
          const page = pages.get(ev.pageId)
          if (!page || page.status !== 'connected') continue
          await processMessengerEvent(db, page, ev)
        } catch (err) {
          console.error('[messenger] event failed:', err instanceof Error ? err.message : err)
        }
      }
    })
  }
  return NextResponse.json({ status: 'received' })
}
