import type { SupabaseClient } from '@supabase/supabase-js'

import { loadAiConfig } from '@/lib/ai/config'
import { generateReply } from '@/lib/ai/generate'
import { retrieveKnowledge } from '@/lib/ai/knowledge'
import { logAiUsage } from '@/lib/ai/usage'
import { chargeAiTokens, hasAiBalance } from '@/lib/wallets/server'

import { MAX_LINES, PUBLIC_ID, toAiMessages, VISITOR_ID, webChatPrompt, type WebChatLine, type WebChatSettings } from './core'

const SETTINGS_COLUMNS =
  'account_id, public_id, enabled, use_ai, title, greeting, color, position, whatsapp_phone, ask_details, allowed_domains, max_ai_replies'

export async function loadWebChat(db: SupabaseClient, publicId: string): Promise<WebChatSettings | null> {
  if (!PUBLIC_ID.test(publicId)) return null
  const { data } = await db.from('web_chat_settings').select(SETTINGS_COLUMNS).eq('public_id', publicId).maybeSingle()
  return (data as WebChatSettings | null) ?? null
}

export interface SessionRow {
  id: string
  visitor_id: string
  messages: WebChatLine[]
  message_count: number
  ai_replies: number
  status: 'open' | 'handover' | 'lead'
  page_url: string | null
  contact_id: string | null
  visitor_name: string | null
}

const SESSION_COLUMNS = 'id, visitor_id, messages, message_count, ai_replies, status, page_url, contact_id, visitor_name'

/** The visitor's session if the id matches their visitor id; never someone else's. */
export async function findSession(db: SupabaseClient, accountId: string, visitorId: string, sessionId: unknown): Promise<SessionRow | null> {
  if (!VISITOR_ID.test(visitorId) || typeof sessionId !== 'string' || !/^[0-9a-f-]{36}$/.test(sessionId)) return null
  const { data } = await db
    .from('web_chat_sessions')
    .select(SESSION_COLUMNS)
    .eq('id', sessionId)
    .eq('account_id', accountId)
    .eq('visitor_id', visitorId)
    .maybeSingle()
  return (data as SessionRow | null) ?? null
}

export async function createSession(db: SupabaseClient, accountId: string, visitorId: string, pageUrl: string | null, greeting: string): Promise<SessionRow> {
  const first: WebChatLine = { role: 'ai', text: greeting, at: new Date().toISOString() }
  const { data, error } = await db
    .from('web_chat_sessions')
    .insert({ account_id: accountId, visitor_id: visitorId, page_url: pageUrl, messages: [first] })
    .select(SESSION_COLUMNS)
    .single()
  if (error || !data) throw new Error('Could not start the chat.')
  return data as SessionRow
}

export async function saveLines(db: SupabaseClient, s: SessionRow, add: WebChatLine[], patch: Record<string, unknown> = {}): Promise<WebChatLine[]> {
  const messages = [...s.messages, ...add].slice(-MAX_LINES)
  await db
    .from('web_chat_sessions')
    .update({
      messages,
      message_count: s.message_count + add.filter((l) => l.role === 'visitor').length,
      updated_at: new Date().toISOString(),
      ...patch,
    })
    .eq('id', s.id)
  return messages
}

export type AiAnswer = { kind: 'reply'; text: string } | { kind: 'handover' } | { kind: 'unavailable' }

/** Asks the workspace's AI for the next reply. Never throws. */
export async function aiAnswer(db: SupabaseClient, settings: WebChatSettings, lines: WebChatLine[]): Promise<AiAnswer> {
  try {
    const config = await loadAiConfig(db, settings.account_id)
    if (!config) return { kind: 'unavailable' }
    if (config.billing === 'metawox' && !(await hasAiBalance(db, settings.account_id))) return { kind: 'unavailable' }
    const messages = toAiMessages(lines)
    if (!messages.length) return { kind: 'unavailable' }
    const question = [...messages].reverse().find((m) => m.role === 'user')?.content ?? ''
    const knowledge = await retrieveKnowledge(db, settings.account_id, config, question)
    const systemPrompt = webChatPrompt({ businessPrompt: config.systemPrompt, knowledge, canHandOver: true })
    const { text, handoff, usage } = await generateReply({ config, systemPrompt, messages })
    void logAiUsage(db, {
      accountId: settings.account_id,
      conversationId: null,
      mode: 'web_chat',
      provider: config.provider,
      model: config.model,
      usage,
      billedToWallet: config.billing === 'metawox',
    })
    if (config.billing === 'metawox') {
      await chargeAiTokens(db, {
        accountId: settings.account_id,
        usage,
        fallbackText: systemPrompt + messages.map((m) => m.content).join('\n') + text,
        mode: 'web_chat',
        model: config.model,
        conversationId: null,
      })
    }
    if (handoff || !text.trim()) return { kind: 'handover' }
    return { kind: 'reply', text: text.trim().slice(0, 2000) }
  } catch (err) {
    console.error('[web chat] AI reply failed:', err)
    return { kind: 'unavailable' }
  }
}
