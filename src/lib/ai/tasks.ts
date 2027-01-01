import type { SupabaseClient } from '@supabase/supabase-js'

import { hasAiBalance } from '@/lib/wallets/server'
import { loadAiConfig } from './config'
import { checkAiUse, generateAndRecord } from './controls-server'
import { AiError, type AiConfig, type ChatMessage } from './types'

export type AiTaskMode = 'insight' | 'follow_up' | 'intent'

export type TaskAi = { ok: true; config: AiConfig } | { ok: false; reason: 'no_ai' | 'no_balance' }

/**
 * The workspace's AI for background tasks (insights, follow-ups). Uses the
 * saved AI setup even when the auto-reply assistant is switched off, since
 * each task has its own switch. Metawox AI needs AI wallet balance.
 */
export async function loadTaskAi(db: SupabaseClient, accountId: string): Promise<TaskAi> {
  const config = await loadAiConfig(db, accountId, { requireActive: false })
  if (!config) return { ok: false, reason: 'no_ai' }
  if (config.billing === 'metawox' && !(await hasAiBalance(db, accountId))) return { ok: false, reason: 'no_balance' }
  return { ok: true, config }
}

/**
 * One AI call for a background task: checked against the AI controls,
 * logged, and charged to the AI wallet for Metawox AI. Throws AiError
 * 'ai_blocked' when a control stops it (callers treat it like a failure).
 */
export async function runAiTask(
  db: SupabaseClient,
  args: {
    accountId: string
    config: AiConfig
    systemPrompt: string
    messages: ChatMessage[]
    mode: AiTaskMode
    conversationId: string | null
    channel?: string | null
    /** Details about the answer for the AI log (never the text itself). */
    outcome?: (text: string) => Record<string, unknown>
  },
): Promise<string> {
  const use = { accountId: args.accountId, feature: args.mode, conversationId: args.conversationId, channel: args.channel ?? null }
  const allowed = await checkAiUse(db, use)
  if (!allowed.ok) throw new AiError(allowed.message, { code: 'ai_blocked', status: 403 })
  const outcome = args.outcome
  const { text } = await generateAndRecord(db, { ...use, outcome: outcome ? (r) => outcome(r.text) : undefined }, {
    config: args.config,
    systemPrompt: args.systemPrompt,
    messages: args.messages,
  })
  return text
}
