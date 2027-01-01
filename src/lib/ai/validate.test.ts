import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'

const h = vi.hoisted(() => ({ fail: false }))
vi.mock('./generate', () => ({
  generateReply: async () => {
    if (h.fail) throw new Error('Incorrect API key')
    return { text: 'OK', handoff: false, usage: { promptTokens: 18, completionTokens: 1, totalTokens: 19 } }
  },
}))

import { validateAiCredentials } from './validate'
import type { AiConfig } from './types'

const config = { provider: 'openai', model: 'gpt-5.4-mini', apiKey: 'x', billing: 'own_key' } as unknown as AiConfig

function db() {
  const insert = vi.fn().mockResolvedValue({ error: null })
  return { db: { from: vi.fn(() => ({ insert })) } as unknown as SupabaseClient, insert }
}

describe('validateAiCredentials', () => {
  it('logs a passed connection test with who ran it', async () => {
    h.fail = false
    const { db: d, insert } = db()
    await validateAiCredentials(config, { db: d, accountId: 'a', userId: 'u', action: 'test' })
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'setup_check', user_id: 'u', total_tokens: 19, details: { action: 'test' } }),
    )
  })

  it('logs a failed test and still throws', async () => {
    h.fail = true
    const { db: d, insert } = db()
    await expect(validateAiCredentials(config, { db: d, accountId: 'a', userId: 'u', action: 'save' })).rejects.toThrow('Incorrect API key')
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ mode: 'setup_check', status: 'failed', error: 'Incorrect API key' }))
  })

  it('logs nothing without a log context', async () => {
    h.fail = false
    await expect(validateAiCredentials(config)).resolves.toBeUndefined()
  })
})
