import { afterEach, describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { authorizeCron } from './auth'

function db(token: string | null): SupabaseClient {
  return {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: token ? { token } : null, error: null }) }) }),
    }),
  } as unknown as SupabaseClient
}

const req = (headers: Record<string, string>) => new Request('https://x/api/automations/cron', { headers })

describe('authorizeCron', () => {
  afterEach(() => {
    delete process.env.AUTOMATION_CRON_SECRET
  })

  it('accepts the database token from the Supabase scheduler', async () => {
    expect(await authorizeCron(req({ 'x-cron-token': 'abc123' }), db('abc123'))).toBe('ok')
    expect(await authorizeCron(req({ 'x-cron-token': 'wrong' }), db('abc123'))).toBe('denied')
    expect(await authorizeCron(req({ 'x-cron-token': 'abc123' }), db(null))).toBe('denied')
  })

  it('keeps the shared secret working', async () => {
    expect(await authorizeCron(req({}), db(null))).toBe('unconfigured')
    process.env.AUTOMATION_CRON_SECRET = 's3cret'
    expect(await authorizeCron(req({ 'x-cron-secret': 's3cret' }), db(null))).toBe('ok')
    expect(await authorizeCron(req({ 'x-cron-secret': 'nope' }), db(null))).toBe('denied')
  })
})
