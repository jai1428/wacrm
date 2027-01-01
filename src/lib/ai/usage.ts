import type { SupabaseClient } from '@supabase/supabase-js'
import type { AiFeature } from './controls'
import type { AiProvider, AiUsage } from './types'

export interface LogAiUsageArgs {
  accountId: string
  /** Null for a use not tied to one chat, or when the chat was deleted. */
  conversationId: string | null
  /** Which kind of AI use this was (ai_usage_log.mode). */
  mode: AiFeature
  /** Null when the use was blocked before any AI was picked. */
  provider: AiProvider | null
  model: string | null
  /** Provider usage. Null still writes a row (every use is logged). */
  usage: AiUsage | null
  /** True when the tokens were charged to the AI wallet. */
  billedToWallet?: boolean
  /** The person who asked; omit for automatic uses. */
  userId?: string | null
  channel?: string | null
  /** 'ok' (default), 'failed' (the AI call errored) or 'blocked' (a control stopped it). */
  status?: 'ok' | 'failed' | 'blocked'
  error?: string | null
  /** Tokens taken from the AI wallet for this use. */
  walletTokens?: number
  /** Tokens to record when the provider reported none (an estimate). */
  estimatedTokens?: number
  details?: Record<string, unknown>
}

/**
 * Append one row to `ai_usage_log` — every AI use is recorded, including
 * failed and blocked ones, so a workspace and the platform can always look
 * back at what was used. NEVER throws: logging must not fail a reply the
 * customer is waiting on, so any DB error is logged and swallowed. Pass the
 * service-role client (the log has no insert policy for signed-in users).
 */
export async function logAiUsage(db: SupabaseClient, args: LogAiUsageArgs): Promise<void> {
  const estimated = !args.usage && (args.estimatedTokens ?? 0) > 0
  const total = args.usage?.totalTokens ?? (estimated ? Math.round(args.estimatedTokens ?? 0) : 0)
  const details = { ...(args.details ?? {}), ...(estimated ? { estimated: true } : {}) }
  try {
    const { error } = await db.from('ai_usage_log').insert({
      account_id: args.accountId,
      conversation_id: args.conversationId,
      mode: args.mode,
      provider: args.provider,
      model: args.model,
      prompt_tokens: args.usage?.promptTokens ?? 0,
      completion_tokens: args.usage?.completionTokens ?? 0,
      total_tokens: total,
      ...(args.billedToWallet ? { billed_to_wallet: true } : {}),
      ...(args.userId ? { user_id: args.userId } : {}),
      ...(args.channel ? { channel: args.channel } : {}),
      ...(args.status && args.status !== 'ok' ? { status: args.status } : {}),
      ...(args.error ? { error: args.error.slice(0, 500) } : {}),
      ...(args.walletTokens ? { wallet_tokens: Math.round(args.walletTokens) } : {}),
      ...(Object.keys(details).length ? { details } : {}),
    })
    if (error) {
      console.error('[ai usage] log insert failed:', error)
    }
  } catch (err) {
    console.error('[ai usage] log insert threw:', err)
  }
}
