// /api/ai/assist — AI sales assistant in the inbox (roadmap #62), agents and up.
//   GET  ?conversation_id=  the chat's latest brief, how many messages came
//        after it, and whether briefs run automatically for long chats
//   POST { conversation_id, action: 'suggest' }  three one-tap replies in the
//        customer's language, grounded in the knowledge base (nothing is sent)
//   POST { conversation_id, action: 'brief' }    intent, sentiment, lead score,
//        summary and next step for the chat; saved so teammates see it too
// Uses the workspace's AI set-up (own key or the AI wallet). Suggestions are
// charged as 'draft', briefs as 'insight'.

import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'

import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { loadAiConfig } from '@/lib/ai/config'
import { buildConversationContext } from '@/lib/ai/context'
import { retrieveKnowledge } from '@/lib/ai/knowledge'
import { generateReply } from '@/lib/ai/generate'
import { buildSystemPrompt } from '@/lib/ai/defaults'
import { latestUserMessage } from '@/lib/ai/query'
import { logAiUsage } from '@/lib/ai/usage'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import { AiError, type AiConfig, type AiUsage, type ChatMessage } from '@/lib/ai/types'
import {
  AUTO_BRIEF_MIN_MESSAGES,
  BRIEF_MESSAGE_LIMIT,
  BRIEF_SYSTEM_PROMPT,
  SUGGEST_INSTRUCTIONS,
  briefMessages,
  parseBrief,
  parseSuggestions,
} from '@/lib/ai/assist'
import { chargeAiTokens, hasAiBalance } from '@/lib/wallets/server'
import { BRAND } from '@/lib/brand'

export const dynamic = 'force-dynamic'

const BRIEF_COLUMNS = 'intent, sentiment, score, summary, next_step, language, messages_read, through_at, created_by, created_at'

type Channel = 'whatsapp' | 'instagram' | 'messenger'

function fail(error: string, status: number, code?: string) {
  return NextResponse.json({ error, ...(code ? { code } : {}) }, { status })
}

async function loadConversation(db: SupabaseClient, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data } = await db.from('conversations').select('id, channel').eq('id', id).maybeSingle()
  return (data as { id: string; channel: string | null } | null) ?? null
}

async function countMessages(db: SupabaseClient, conversationId: string, after?: string | null) {
  let q = db.from('messages').select('id', { count: 'exact', head: true }).eq('conversation_id', conversationId)
  if (after) q = q.gt('created_at', after)
  const { count } = await q
  return count ?? 0
}

async function latestMessageAt(db: SupabaseClient, conversationId: string) {
  const { data } = await db
    .from('messages')
    .select('created_at')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  return (data?.created_at as string | undefined) ?? null
}

function briefOut(row: Record<string, unknown> | null) {
  if (!row) return null
  return {
    intent: row.intent as string,
    sentiment: row.sentiment as string,
    score: Number(row.score),
    summary: Array.isArray(row.summary) ? (row.summary as string[]) : [],
    nextStep: (row.next_step as string | null) ?? null,
    language: (row.language as string | null) ?? null,
    messagesRead: Number(row.messages_read ?? 0),
    throughAt: (row.through_at as string | null) ?? null,
    createdAt: row.created_at as string,
    createdBy: (row.created_by as string | null) ?? null,
  }
}

export async function GET(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('agent')
    const id = new URL(request.url).searchParams.get('conversation_id') ?? ''
    const conversation = await loadConversation(supabase, id)
    if (!conversation) return fail('Chat not found.', 404)
    const [{ data: row }, { data: features }, total] = await Promise.all([
      supabase.from('conversation_briefs').select(BRIEF_COLUMNS).eq('conversation_id', id).maybeSingle(),
      supabase.from('ai_features').select('auto_brief').eq('account_id', accountId).maybeSingle(),
      countMessages(supabase, id),
    ])
    const brief = briefOut(row as Record<string, unknown> | null)
    const newMessages = brief ? await countMessages(supabase, id, brief.throughAt) : total
    return NextResponse.json({
      brief,
      newMessages,
      totalMessages: total,
      autoBrief: features?.auto_brief === true,
      autoBriefMinMessages: AUTO_BRIEF_MIN_MESSAGES,
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

async function charge(args: {
  accountId: string
  userId: string
  conversationId: string
  config: AiConfig
  mode: 'draft' | 'insight'
  usage: AiUsage | null
  fallbackText: string
}) {
  const admin = supabaseAdmin()
  try {
    void logAiUsage(admin, {
      accountId: args.accountId,
      conversationId: args.conversationId,
      mode: args.mode,
      provider: args.config.provider,
      model: args.config.model,
      usage: args.usage,
      billedToWallet: args.config.billing === 'metawox',
    })
  } catch (err) {
    console.error('[ai/assist] usage log skipped:', err)
  }
  if (args.config.billing === 'metawox') {
    await chargeAiTokens(admin, {
      accountId: args.accountId,
      usage: args.usage,
      fallbackText: args.fallbackText,
      mode: args.mode,
      model: args.config.model,
      conversationId: args.conversationId,
      actorUserId: args.userId,
    })
  }
}

export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')

    const userLimit = checkRateLimit(`ai-draft:${userId}`, RATE_LIMITS.aiDraft)
    if (!userLimit.success) return rateLimitResponse(userLimit)
    const accountLimit = checkRateLimit(`ai-draft-acct:${accountId}`, RATE_LIMITS.aiDraftAccount)
    if (!accountLimit.success) return rateLimitResponse(accountLimit)

    const body = (await request.json().catch(() => null)) as { conversation_id?: unknown; action?: unknown } | null
    const action = body?.action === 'brief' ? 'brief' : body?.action === 'suggest' ? 'suggest' : null
    const conversationId = typeof body?.conversation_id === 'string' ? body.conversation_id : ''
    if (!action) return fail('Unknown action.', 400)
    const conversation = await loadConversation(supabase, conversationId)
    if (!conversation) return fail('Chat not found.', 404)

    const config = await loadAiConfig(supabase, accountId).catch((err) => {
      console.error('[ai/assist] loadAiConfig error:', err)
      throw new AiError('The saved AI key could not be read. Save it again in AI agents → Setup.', {
        code: 'key_decrypt_failed',
        status: 400,
      })
    })
    if (!config) return fail('Set up AI in AI agents → Setup first.', 400, 'ai_not_configured')
    if (config.billing === 'metawox' && !(await hasAiBalance(supabaseAdmin(), accountId))) {
      return fail(`Your AI wallet is empty, so ${BRAND.name} AI is paused. Recharge in Settings → Wallet.`, 402, 'ai_wallet_empty')
    }

    const channel: Channel =
      conversation.channel === 'instagram' ? 'instagram' : conversation.channel === 'messenger' ? 'messenger' : 'whatsapp'

    if (action === 'suggest') {
      const messages: ChatMessage[] = await buildConversationContext(supabase, conversationId)
      if (messages.length === 0) return fail('There is nothing in this chat to reply to yet.', 400, 'no_messages')
      const knowledge = await retrieveKnowledge(supabase, accountId, config, latestUserMessage(messages))
      const systemPrompt = `${buildSystemPrompt({ userPrompt: config.systemPrompt, mode: 'draft', knowledge, channel })}\n\n${SUGGEST_INSTRUCTIONS}`
      const { text, usage } = await generateReply({ config, systemPrompt, messages })
      await charge({
        accountId,
        userId,
        conversationId,
        config,
        mode: 'draft',
        usage,
        fallbackText: systemPrompt + messages.map((m) => m.content).join('\n') + text,
      })
      const suggestions = parseSuggestions(text)
      if (!suggestions) return fail('The AI did not return a reply. Try again.', 502, 'empty')
      return NextResponse.json({ ...suggestions, usedKnowledge: knowledge.length > 0 })
    }

    // Brief.
    const [chat, throughAt] = await Promise.all([
      buildConversationContext(supabase, conversationId, BRIEF_MESSAGE_LIMIT),
      latestMessageAt(supabase, conversationId),
    ])
    if (chat.length < 2) return fail('This chat is too short to brief yet.', 400, 'no_messages')
    const messages = briefMessages(chat)
    const systemPrompt = config.systemPrompt?.trim()
      ? `${BRIEF_SYSTEM_PROMPT}\n\nAbout the business (context only):\n${config.systemPrompt.trim().slice(0, 1500)}`
      : BRIEF_SYSTEM_PROMPT
    const { text, usage } = await generateReply({ config, systemPrompt, messages })
    await charge({
      accountId,
      userId,
      conversationId,
      config,
      mode: 'insight',
      usage,
      fallbackText: systemPrompt + messages[0].content + text,
    })
    const brief = parseBrief(text)
    if (!brief) return fail('The AI did not return a brief. Try again.', 502, 'empty')

    const row = {
      conversation_id: conversationId,
      account_id: accountId,
      intent: brief.intent,
      sentiment: brief.sentiment,
      score: brief.score,
      summary: brief.summary,
      next_step: brief.nextStep,
      language: brief.language,
      messages_read: chat.length,
      through_at: throughAt,
      created_by: userId,
      created_at: new Date().toISOString(),
    }
    const { data: saved, error } = await supabaseAdmin()
      .from('conversation_briefs')
      .upsert(row, { onConflict: 'conversation_id' })
      .select(BRIEF_COLUMNS)
      .single()
    if (error) console.error('[ai/assist] brief save failed:', error.message)
    return NextResponse.json({
      brief: briefOut((saved as Record<string, unknown> | null) ?? row),
      newMessages: 0,
    })
  } catch (err) {
    if (err instanceof AiError) return fail(err.message, err.status, err.code)
    return toErrorResponse(err)
  }
}
