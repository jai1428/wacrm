import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { checkRateLimit, getClientIp } from '@/lib/rate-limit'
import { cleanText, corsHeaders, originAllowed, VISITOR_ID, whatsappLink, type WebChatLine } from '@/lib/webchat/core'
import { aiAnswer, createSession, findSession, loadWebChat, saveLines } from '@/lib/webchat/server'

export const maxDuration = 30

/** Visitor messages allowed in one chat. */
const MAX_VISITOR_MESSAGES = 60

const HANDOVER_TEXT = 'Let me connect you with our team.'
const NO_AI_TEXT = 'Thanks! Our team will get back to you.'

export function OPTIONS(request: Request) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(request.headers.get('origin')) })
}

/**
 * POST /api/webchat/:id/message { visitor, session?, text, page? } — public.
 * Saves the visitor's message and returns the AI's reply, or asks the
 * widget to hand over to the team.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const origin = request.headers.get('origin')
  const headers = corsHeaders(origin)
  const ip = getClientIp(request)
  if (!checkRateLimit(`webchat-msg:${ip}`, { limit: 20, windowMs: 60_000 }).success) {
    return NextResponse.json({ error: 'You are sending messages too quickly. Please wait a moment.' }, { status: 429, headers })
  }
  const { id } = await params
  const db = supabaseAdmin()
  const s = await loadWebChat(db, id)
  if (!s || !s.enabled) return NextResponse.json({ error: 'Chat is not available.' }, { status: 404, headers })
  if (!originAllowed(origin, s.allowed_domains)) return NextResponse.json({ error: 'Chat is not available here.' }, { status: 403, headers })
  if (!checkRateLimit(`webchat-acct:${s.account_id}`, { limit: 300, windowMs: 60_000 }).success) {
    return NextResponse.json({ error: 'Chat is busy. Please try again in a minute.' }, { status: 429, headers })
  }

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const visitor = typeof body.visitor === 'string' ? body.visitor : ''
  const text = cleanText(body.text)
  if (!VISITOR_ID.test(visitor) || !text) return NextResponse.json({ error: 'Type a message.' }, { status: 400, headers })
  const page = typeof body.page === 'string' && /^https?:\/\//.test(body.page) ? body.page.slice(0, 500) : null

  let session = await findSession(db, s.account_id, visitor, body.session)
  if (!session) session = await createSession(db, s.account_id, visitor, page, s.greeting)
  if (session.message_count >= MAX_VISITOR_MESSAGES) {
    return NextResponse.json({ error: 'This chat is full. Please continue on WhatsApp or leave your number.' }, { status: 429, headers })
  }

  const now = () => new Date().toISOString()
  const visitorLine: WebChatLine = { role: 'visitor', text, at: now() }
  const lines = [...session.messages, visitorLine]

  // Already with the team, AI off, or out of AI replies: no AI answer.
  const aiAllowed = s.use_ai && session.status === 'open' && session.ai_replies < s.max_ai_replies
  const answer = aiAllowed ? await aiAnswer(db, s, lines) : ({ kind: 'unavailable' } as const)

  if (answer.kind === 'reply') {
    await saveLines(db, session, [visitorLine, { role: 'ai', text: answer.text, at: now() }], { ai_replies: session.ai_replies + 1 })
    return NextResponse.json({ session: session.id, reply: answer.text, handover: false }, { headers })
  }

  // Hand over: the widget offers WhatsApp and asks for details.
  const already = session.status !== 'open'
  const reply = already ? (session.status === 'lead' ? NO_AI_TEXT : null) : answer.kind === 'handover' || s.use_ai ? HANDOVER_TEXT : NO_AI_TEXT
  const add: WebChatLine[] = [visitorLine]
  if (reply) add.push({ role: 'ai', text: reply, at: now() })
  await saveLines(db, session, add, already ? {} : { status: 'handover' })
  return NextResponse.json(
    { session: session.id, reply, handover: true, whatsapp: s.whatsapp_phone ? whatsappLink(s.whatsapp_phone, session.visitor_name) : null },
    { headers },
  )
}
