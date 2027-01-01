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
import { dispatchMessengerInbound } from '@/lib/messenger/inbound'
import { parseFbFeedComments } from '@/lib/messenger/feed'
import { processFbComment } from '@/lib/messenger/comments'
import { parseLeadgenWebhook } from '@/lib/lead-ads/leads'
import { processLead } from '@/lib/lead-ads/server'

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

/** Page ids a delivery is for, whatever events it holds. */
function deliveredPageIds(body: unknown): string[] {
  if (typeof body !== 'object' || body === null) return []
  const entry = (body as { object?: unknown; entry?: unknown }).entry
  if ((body as { object?: unknown }).object !== 'page' || !Array.isArray(entry)) return []
  const ids = entry
    .map((e) => (typeof e === 'object' && e !== null ? String((e as { id?: unknown }).id ?? '') : ''))
    .filter((id) => /^\d{5,30}$/.test(id))
  return [...new Set(ids)]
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
  const pageIds = deliveredPageIds(body)
  if (pageIds.length > 0) {
    after(async () => {
      const db = supabaseAdmin()
      // Settings shows when Facebook last reached Metawox for the Page.
      await db.from('messenger_pages').update({ last_webhook_at: new Date().toISOString() }).in('page_id', pageIds)
      const pages = new Map<string, MessengerPageRow | null>()
      for (const ev of events) {
        try {
          if (!pages.has(ev.pageId)) pages.set(ev.pageId, await loadPageByPageId(db, ev.pageId))
          const page = pages.get(ev.pageId)
          if (!page || page.status !== 'connected') continue
          const outcome = await processMessengerEvent(db, page, ev)
          if (outcome.inbound) await dispatchMessengerInbound(db, page, outcome.inbound)
          if (outcome.result === 'skipped') {
            await db
              .from('messenger_pages')
              .update({ last_error: 'A Messenger message could not be saved (contact or chat failed).' })
              .eq('page_id', ev.pageId)
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err)
          console.error('[messenger] event failed:', message)
          await db.from('messenger_pages').update({ last_error: message.slice(0, 500) }).eq('page_id', ev.pageId)
        }
      }
      // Comments on the Page's posts (feed).
      for (const c of parseFbFeedComments(body)) {
        try {
          if (!pages.has(c.pageId)) pages.set(c.pageId, await loadPageByPageId(db, c.pageId))
          const page = pages.get(c.pageId)
          if (!page || page.status !== 'connected') continue
          await processFbComment(db, page, c)
        } catch (err) {
          console.error('[messenger] comment failed:', err instanceof Error ? err.message : err)
        }
      }
      // Lead form submissions (roadmap #72).
      for (const lead of parseLeadgenWebhook(body)) {
        try {
          if (!pages.has(lead.pageId)) pages.set(lead.pageId, await loadPageByPageId(db, lead.pageId))
          const page = pages.get(lead.pageId)
          if (!page || page.status !== 'connected') continue
          await processLead(db, page, lead.leadgenId, lead.formId, 'webhook')
        } catch (err) {
          console.error('[lead-ads] lead failed:', err instanceof Error ? err.message : err)
        }
      }
    })
  }
  return NextResponse.json({ status: 'received' })
}
