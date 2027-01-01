import { describe, it, expect, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'

// decrypt is identity in tests so we don't depend on real ciphertext.
vi.mock('@/lib/whatsapp/encryption', () => ({
  decrypt: (v: string) => `plain:${v}`,
}))

import { loadAiConfig } from './config'

// `ownKeys`: whether the platform allows this workspace its own AI keys (ai_controls).
function dbReturning(row: Record<string, unknown> | null, ownKeys = true): SupabaseClient {
  let table = ''
  const chain = {
    from: (t: string) => {
      table = t
      return chain
    },
    select: () => chain,
    eq: () => chain,
    maybeSingle: () =>
      Promise.resolve({ data: table === 'ai_controls' ? { own_keys_allowed: ownKeys } : row, error: null }),
  }
  return chain as unknown as SupabaseClient
}

const ROW = {
  provider: 'openai',
  model: 'gpt-x',
  base_url: null,
  api_key: 'enc-key',
  system_prompt: null,
  is_active: false,
  auto_reply_enabled: false,
  auto_reply_max_per_conversation: 3,
  embeddings_api_key: null,
}

describe('loadAiConfig requireActive', () => {
  it('returns null for an inactive config by default', async () => {
    expect(await loadAiConfig(dbReturning(ROW), 'acct')).toBeNull()
  })

  it('returns the config when requireActive is false (Playground path)', async () => {
    const config = await loadAiConfig(dbReturning(ROW), 'acct', {
      requireActive: false,
    })
    expect(config).not.toBeNull()
    expect(config!.provider).toBe('openai')
    expect(config!.baseUrl).toBeNull()
    expect(config!.apiKey).toBe('plain:enc-key')
  })

  it('returns null for an own key the platform has not allowed', async () => {
    expect(await loadAiConfig(dbReturning({ ...ROW, is_active: true }, false), 'acct')).toBeNull()
    expect(await loadAiConfig(dbReturning({ ...ROW, is_active: true }, true), 'acct')).not.toBeNull()
  })

  it('returns null when there is no row', async () => {
    expect(
      await loadAiConfig(dbReturning(null), 'acct', { requireActive: false }),
    ).toBeNull()
  })
})
