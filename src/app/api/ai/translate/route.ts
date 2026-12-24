import { NextResponse } from 'next/server'

import { supabaseAdmin } from '@/lib/ai/admin-client'
import { loadAiConfig } from '@/lib/ai/config'
import { generateReply } from '@/lib/ai/generate'
import { AiError } from '@/lib/ai/types'
import { logAiUsage } from '@/lib/ai/usage'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { isChatLanguage, parseTranslation, translatePrompt } from '@/lib/translate/core'
import { chargeAiTokens, hasAiBalance } from '@/lib/wallets/server'

const MAX_CHARS = 4000

/**
 * POST /api/ai/translate (agent+)
 *   { message_id, target }  translate a message in a chat (kept, so it's charged once)
 *   { text, target }        translate a reply before sending
 * Returns { text, source }. Uses the workspace's AI setup.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')
    const userLimit = checkRateLimit(`ai-translate:${userId}`, { limit: 60, windowMs: 60_000 })
    if (!userLimit.success) return rateLimitResponse(userLimit)
    const acctLimit = checkRateLimit(`ai-translate-acct:${accountId}`, { limit: 300, windowMs: 60_000 })
    if (!acctLimit.success) return rateLimitResponse(acctLimit)

    const body = (await request.json().catch(() => ({}))) as { message_id?: unknown; text?: unknown; target?: unknown }
    if (!isChatLanguage(body.target)) return NextResponse.json({ error: 'Choose a language to translate into.' }, { status: 400 })
    const target = body.target
    const admin = supabaseAdmin()

    let source = ''
    let messageId: string | null = null
    let conversationId: string | null = null
    if (typeof body.message_id === 'string') {
      // RLS: only messages in the caller's workspace are found.
      const { data: msg } = await supabase.from('messages').select('id, conversation_id, content_text').eq('id', body.message_id).maybeSingle()
      if (!msg) return NextResponse.json({ error: 'Message not found.' }, { status: 404 })
      const { data: cached } = await admin
        .from('message_translations')
        .select('text, source_language')
        .eq('message_id', msg.id)
        .eq('language', target)
        .maybeSingle()
      if (cached) return NextResponse.json({ text: cached.text, source: cached.source_language, cached: true })
      source = String(msg.content_text ?? '')
      messageId = msg.id as string
      conversationId = msg.conversation_id as string
    } else if (typeof body.text === 'string') {
      source = body.text
    }
    source = source.trim()
    if (!source) return NextResponse.json({ error: 'There is no text to translate.' }, { status: 400 })
    if (source.length > MAX_CHARS) return NextResponse.json({ error: 'That text is too long to translate at once.' }, { status: 400 })

    const config = await loadAiConfig(supabase, accountId).catch(() => {
      throw new AiError('The saved AI key could not be read. Save it again in AI Agents.', { code: 'key_decrypt_failed', status: 400 })
    })
    if (!config) {
      return NextResponse.json({ error: 'Set up AI in AI Agents to translate chats.', code: 'ai_not_configured' }, { status: 400 })
    }
    if (config.billing === 'metawox' && !(await hasAiBalance(admin, accountId))) {
      return NextResponse.json({ error: 'Your AI wallet is empty. Recharge it to translate.', code: 'ai_wallet_empty' }, { status: 402 })
    }

    const systemPrompt = translatePrompt(target)
    const { text: raw, usage } = await generateReply({ config, systemPrompt, messages: [{ role: 'user', content: source }] })
    const result = parseTranslation(raw)
    if (!result) return NextResponse.json({ error: 'The translation came back empty. Try again.' }, { status: 502 })

    void logAiUsage(admin, { accountId, conversationId, mode: 'translate', provider: config.provider, model: config.model, usage, billedToWallet: config.billing === 'metawox' })
    if (config.billing === 'metawox') {
      await chargeAiTokens(admin, {
        accountId,
        usage,
        fallbackText: systemPrompt + source + raw,
        mode: 'translate',
        model: config.model,
        conversationId,
        actorUserId: userId,
      })
    }
    if (messageId) {
      await admin
        .from('message_translations')
        .upsert({ message_id: messageId, language: target, source_language: result.source, text: result.text.slice(0, 8000) }, { onConflict: 'message_id,language' })
    }
    return NextResponse.json({ text: result.text, source: result.source })
  } catch (err) {
    if (err instanceof AiError) return NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
    return toErrorResponse(err)
  }
}
