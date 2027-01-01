import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { metawoxAiPlatform } from '@/lib/ai/config'
import { checkAiUse, generateAndRecord } from '@/lib/ai/controls-server'
import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'
import { rankArticles } from '@/lib/help/articles'
import { cleanHelpAnswer, helpSystemPrompt } from '@/lib/help/assistant'
import { checkRateLimit } from '@/lib/rate-limit'

export const maxDuration = 30

const DAILY_QUESTIONS = 30

/**
 * POST /api/help/ask { question } → { answer, articles }
 *
 * "Ask Metawox" (roadmap #21): answers how-to questions from the help
 * articles, on Metawox's own AI key, free for workspaces (30 questions a
 * day per person). Without the platform key it returns the best-matching
 * articles and answer: null.
 */
export async function POST(request: Request) {
  try {
    const { userId, accountId, role } = await getCurrentAccount()
    const body = (await request.json().catch(() => ({}))) as { question?: unknown }
    const question = typeof body.question === 'string' ? body.question.trim().slice(0, 500) : ''
    if (question.length < 3) return NextResponse.json({ error: 'Please type a question.' }, { status: 400 })

    const matches = rankArticles(question, 4)
    const articles = matches.map((a) => ({ slug: a.slug, title: a.title }))

    const platform = metawoxAiPlatform()
    if (!platform) return NextResponse.json({ answer: null, articles, reason: 'not_configured' })

    const limit = checkRateLimit(`help-ask:${userId}`, { limit: DAILY_QUESTIONS, windowMs: 24 * 60 * 60 * 1000 })
    if (!limit.success) {
      return NextResponse.json({ answer: null, articles, reason: 'limit', error: 'You have asked a lot today. The guides below should help.' })
    }

    const use = { accountId, feature: 'help' as const, userId, role }
    const allowed = await checkAiUse(supabaseAdmin(), use)
    if (!allowed.ok) return NextResponse.json({ answer: null, articles, reason: 'blocked', error: allowed.message })

    // Free for workspaces (platform key), but logged like every AI use.
    const { text } = await generateAndRecord(supabaseAdmin(), use, {
      config: {
        ...platform,
        billing: 'own_key',
        baseUrl: null,
        systemPrompt: null,
        isActive: true,
        autoReplyEnabled: false,
        autoReplyMaxPerConversation: 0,
        handoffAgentId: null,
        embeddingsApiKey: null,
      },
      systemPrompt: helpSystemPrompt(matches.length ? matches : rankArticles('whatsapp contacts templates', 3)),
      messages: [{ role: 'user', content: question }],
    })
    return NextResponse.json({ answer: cleanHelpAnswer(text) || null, articles })
  } catch (err) {
    if (err instanceof Error && err.name === 'AiError') {
      return NextResponse.json({ answer: null, articles: [], reason: 'ai_error' })
    }
    return toErrorResponse(err)
  }
}
