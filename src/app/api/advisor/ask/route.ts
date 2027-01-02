import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import type { ChatMessage } from '@/lib/ai/types'
import { MAX_HISTORY, MAX_QUESTION } from '@/lib/advisor/advisor'
import { answerQuestion } from '@/lib/advisor/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'

export const maxDuration = 60

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** POST /api/advisor/ask — { reportId, question, history } → { answer }. Owners and admins. */
export async function POST(request: Request) {
  try {
    const ctx = await requireRole('admin')
    const limited = checkRateLimit(`advisor-ask:${ctx.userId}`, { limit: 20, windowMs: 10 * 60_000 })
    if (!limited.success) return rateLimitResponse(limited)
    const body = (await request.json().catch(() => ({}))) as { reportId?: unknown; question?: unknown; history?: unknown }
    const question = typeof body.question === 'string' ? body.question.trim() : ''
    if (!question) return NextResponse.json({ error: 'Type a question first.' }, { status: 400 })
    if (question.length > MAX_QUESTION) return NextResponse.json({ error: `Keep the question under ${MAX_QUESTION} characters.` }, { status: 400 })
    if (typeof body.reportId !== 'string' || !UUID.test(body.reportId)) return NextResponse.json({ error: 'Write advice first.' }, { status: 400 })
    const history: ChatMessage[] = (Array.isArray(body.history) ? body.history : [])
      .filter((m): m is ChatMessage => !!m && typeof m === 'object' && ((m as ChatMessage).role === 'user' || (m as ChatMessage).role === 'assistant') && typeof (m as ChatMessage).content === 'string')
      .slice(-MAX_HISTORY)

    const result = await answerQuestion(supabaseAdmin(), {
      accountId: ctx.accountId,
      userId: ctx.userId,
      role: ctx.role,
      reportId: body.reportId,
      question,
      history,
    })
    if (result.ok) return NextResponse.json({ answer: result.answer })
    const status = result.reason === 'no_advice' ? 404 : result.reason === 'failed' ? 502 : 409
    return NextResponse.json({ error: result.message ?? null, code: result.reason }, { status })
  } catch (err) {
    return toErrorResponse(err)
  }
}
