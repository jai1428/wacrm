import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { findOrCreateContact, resolveAuditUserId } from '@/lib/api/v1/contacts'
import { checkRateLimit, getClientIp } from '@/lib/rate-limit'
import { cleanText, corsHeaders, originAllowed, transcriptNote, visitorPhone, VISITOR_ID, whatsappLink, type WebChatLine } from '@/lib/webchat/core'
import { createSession, findSession, loadWebChat, saveLines } from '@/lib/webchat/server'

export function OPTIONS(request: Request) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(request.headers.get('origin')) })
}

/**
 * POST /api/webchat/:id/details { visitor, session?, name, phone } — public.
 * The visitor leaves their WhatsApp number: they become a contact (lead
 * source "Website chat") with the chat saved as a note, and get a link
 * to continue on WhatsApp.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const origin = request.headers.get('origin')
  const headers = corsHeaders(origin)
  const ip = getClientIp(request)
  if (!checkRateLimit(`webchat-lead:${ip}`, { limit: 5, windowMs: 10 * 60_000 }).success) {
    return NextResponse.json({ error: 'Too many tries. Please wait a few minutes.' }, { status: 429, headers })
  }
  const { id } = await params
  const db = supabaseAdmin()
  const s = await loadWebChat(db, id)
  if (!s || !s.enabled) return NextResponse.json({ error: 'Chat is not available.' }, { status: 404, headers })
  if (!originAllowed(origin, s.allowed_domains)) return NextResponse.json({ error: 'Chat is not available here.' }, { status: 403, headers })

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const visitor = typeof body.visitor === 'string' ? body.visitor : ''
  const name = cleanText(body.name)?.replace(/\s+/g, ' ').slice(0, 120) ?? null
  const phone = visitorPhone(body.phone)
  if (!VISITOR_ID.test(visitor)) return NextResponse.json({ error: 'Please reload the page and try again.' }, { status: 400, headers })
  if (!phone) return NextResponse.json({ error: 'Enter your WhatsApp number with country code, for example +91 98765 43210.' }, { status: 400, headers })
  const page = typeof body.page === 'string' && /^https?:\/\//.test(body.page) ? body.page.slice(0, 500) : null

  let session = await findSession(db, s.account_id, visitor, body.session)
  if (!session) session = await createSession(db, s.account_id, visitor, page, s.greeting)

  const auditUserId = await resolveAuditUserId(db, s.account_id)
  const contact = await findOrCreateContact(db, s.account_id, auditUserId, { phone: `+${phone}`, name: name || null })
  if (contact.created) await db.from('contacts').update({ lead_source: 'website_chat' }).eq('id', contact.id)
  else if (name) {
    const { data: row } = await db.from('contacts').select('name, phone').eq('id', contact.id).maybeSingle()
    if (row && (!row.name || row.name === row.phone)) await db.from('contacts').update({ name }).eq('id', contact.id)
  }

  const line: WebChatLine = { role: 'system', text: `Left their number${name ? ` as ${name}` : ''}.`, at: new Date().toISOString() }
  const lines = await saveLines(db, session, [line], { status: 'lead', contact_id: contact.id, visitor_name: name })
  if (lines.some((l) => l.role === 'visitor')) {
    await db.from('contact_notes').insert({
      contact_id: contact.id,
      account_id: s.account_id,
      user_id: auditUserId,
      note_text: transcriptNote(lines, session.page_url ?? page),
    })
  }

  return NextResponse.json(
    { session: session.id, whatsapp: s.whatsapp_phone ? whatsappLink(s.whatsapp_phone, name) : null },
    { headers },
  )
}
