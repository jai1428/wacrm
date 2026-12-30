import type { SupabaseClient } from '@supabase/supabase-js'

import { chargeAiTokens, hasAiBalance } from '@/lib/wallets/server'
import { loadAiConfig } from './config'
import { generateReply } from './generate'
import { logAiUsage } from './usage'
import type { AiConfig, ChatMessage } from './types'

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

/** One AI call for a background task: logged, and charged to the AI wallet for Metawox AI. */
export async function runAiTask(
  db: SupabaseClient,
  args: {
    accountId: string
    config: AiConfig
    systemPrompt: string
    messages: ChatMessage[]
    mode: AiTaskMode
    conversationId: string | null
  },
): Promise<string> {
  const { text, usage } = await generateReply({
    config: args.config,
    systemPrompt: args.systemPrompt,
    messages: args.messages,
  })
  await logAiUsage(db, {
    accountId: args.accountId,
    conversationId: args.conversationId,
    mode: args.mode,
    provider: args.config.provider,
    model: args.config.model,
    usage,
    billedToWallet: args.config.billing === 'metawox',
  })
  if (args.config.billing === 'metawox') {
    await chargeAiTokens(db, {
      accountId: args.accountId,
      usage,
      fallbackText: args.systemPrompt + args.messages.map((m) => m.content).join('\n') + text,
      mode: args.mode,
      model: args.config.model,
      conversationId: args.conversationId,
    })
  }
  return text
}
