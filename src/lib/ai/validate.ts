import type { SupabaseClient } from '@supabase/supabase-js'

import { supabaseAdmin } from './admin-client'
import { generateReply } from './generate'
import { logAiUsage } from './usage'
import type { AiConfig } from './types'

/** Who ran a connection test, so it goes in the AI log (roadmap #80). */
export interface TestLog {
  db: SupabaseClient
  accountId: string
  userId: string
  /** 'test' for the Test key button, 'save' when saving a new AI setup. */
  action: 'test' | 'save'
}

/** Log context for a connection test; undefined (no logging) without a service role, e.g. in tests. */
export function testLog(accountId: string, userId: string, action: TestLog['action']): TestLog | undefined {
  try {
    return { db: supabaseAdmin(), accountId, userId, action }
  } catch {
    return undefined
  }
}

/**
 * Cheap liveness + auth check: one tiny generation against the
 * configured provider/model with the caller's key. Throws `AiError`
 * (invalid_key / rate_limited / network / timeout) on failure, resolves
 * on success. Used by the settings "Test key" button and before
 * persisting a config — the same "verify before save" discipline the
 * WhatsApp config uses with Meta. With `log`, the test is recorded in the
 * AI log as a connection test (ok or failed).
 */
export async function validateAiCredentials(config: AiConfig, log?: TestLog): Promise<void> {
  try {
    const { usage } = await generateReply({
      config,
      systemPrompt: 'You are a connectivity check. Reply with the single word: OK.',
      messages: [{ role: 'user', content: 'ping' }],
    })
    if (log) {
      await logAiUsage(log.db, {
        accountId: log.accountId,
        conversationId: null,
        mode: 'setup_check',
        provider: config.provider,
        model: config.model,
        usage,
        estimatedTokens: usage ? 0 : 20,
        userId: log.userId,
        details: { action: log.action },
      })
    }
  } catch (err) {
    if (log) {
      await logAiUsage(log.db, {
        accountId: log.accountId,
        conversationId: null,
        mode: 'setup_check',
        provider: config.provider,
        model: config.model,
        usage: null,
        userId: log.userId,
        status: 'failed',
        error: err instanceof Error ? err.message : String(err),
        details: { action: log.action },
      })
    }
    throw err
  }
}
