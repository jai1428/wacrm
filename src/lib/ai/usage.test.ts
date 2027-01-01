import { describe, it, expect, vi } from 'vitest'
import { logAiUsage } from './usage'
import type { SupabaseClient } from '@supabase/supabase-js'

function fakeDb() {
  const insert = vi.fn().mockResolvedValue({ error: null })
  const db = { from: vi.fn(() => ({ insert })) }
  return { db: db as unknown as SupabaseClient, insert, from: db.from }
}

describe('logAiUsage', () => {
  it('inserts a row mapping normalized usage to the log columns', async () => {
    const { db, insert, from } = fakeDb()
    await logAiUsage(db, {
      accountId: 'acct-1',
      conversationId: 'conv-1',
      mode: 'auto_reply',
      provider: 'anthropic',
      model: 'claude-x',
      usage: { promptTokens: 30, completionTokens: 6, totalTokens: 36 },
    })
    expect(from).toHaveBeenCalledWith('ai_usage_log')
    expect(insert).toHaveBeenCalledWith({
      account_id: 'acct-1',
      conversation_id: 'conv-1',
      mode: 'auto_reply',
      provider: 'anthropic',
      model: 'claude-x',
      prompt_tokens: 30,
      completion_tokens: 6,
      total_tokens: 36,
    })
  })

  it('still logs a row when the provider reported no usage', async () => {
    const { db, insert } = fakeDb()
    await logAiUsage(db, {
      accountId: 'acct-1',
      conversationId: null,
      mode: 'draft',
      provider: 'openai',
      model: 'gpt-x',
      usage: null,
      estimatedTokens: 120,
    })
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'draft', total_tokens: 120, prompt_tokens: 0, details: { estimated: true } }),
    )
  })

  it('records who asked, the channel, a block and wallet tokens', async () => {
    const { db, insert } = fakeDb()
    await logAiUsage(db, {
      accountId: 'acct-1',
      conversationId: 'conv-1',
      mode: 'suggest',
      provider: null,
      model: null,
      usage: null,
      userId: 'user-1',
      channel: 'instagram',
      status: 'blocked',
      error: 'role',
    })
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: 'user-1', channel: 'instagram', status: 'blocked', error: 'role', total_tokens: 0 }),
    )
    const { db: db2, insert: insert2 } = fakeDb()
    await logAiUsage(db2, {
      accountId: 'a', conversationId: null, mode: 'insight', provider: 'openai', model: 'm',
      usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 }, billedToWallet: true, walletTokens: 15,
    })
    expect(insert2).toHaveBeenCalledWith(expect.objectContaining({ billed_to_wallet: true, wallet_tokens: 15 }))
    expect(insert2.mock.calls[0][0]).not.toHaveProperty('status')
  })

  it('never throws when the insert errors', async () => {
    const insert = vi.fn().mockResolvedValue({ error: { message: 'boom' } })
    const db = { from: vi.fn(() => ({ insert })) } as unknown as SupabaseClient
    await expect(
      logAiUsage(db, {
        accountId: 'acct-1',
        conversationId: 'conv-1',
        mode: 'draft',
        provider: 'openai',
        model: 'gpt-x',
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      }),
    ).resolves.toBeUndefined()
  })
})
