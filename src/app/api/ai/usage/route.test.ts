import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  args: null as Record<string, unknown> | null,
  error: null as { message: string } | null,
}))

vi.mock('next/server', () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 }),
  },
}))

vi.mock('@/lib/ai/admin-client', () => ({
  supabaseAdmin: () => ({
    from: () => ({
      select: () => ({
        in: async () => ({ data: [{ user_id: 'u1', full_name: 'Asha', email: 'a@x.in' }], error: null }),
      }),
    }),
  }),
}))

vi.mock('@/lib/auth/account', () => ({
  requireRole: async () => ({
    accountId: 'acc-1',
    userId: 'user-1',
    role: 'admin',
    supabase: {
      rpc: async (_fn: string, args: Record<string, unknown>) => {
        h.args = args
        return { data: h.error ? null : h.rows, error: h.error }
      },
    },
  }),
  toErrorResponse: () => ({ body: { error: 'error' }, status: 500 }),
}))

import { GET } from './route'

type Body = {
  window_days: number
  time_zone: string
  totals: { calls: number; tokens: number; blocked: number }
  byPerson: { userId: string | null; name: string | null }[]
  daily: { date: string }[]
}

function get(query: string) {
  return GET(new Request(`http://t/api/ai/usage?${query}`)) as unknown as Promise<{ status: number; body: Body }>
}

beforeEach(() => {
  h.rows = []
  h.args = null
  h.error = null
})

describe('GET /api/ai/usage', () => {
  it('defaults to 30 days and caps at 366', async () => {
    expect((await get('')).body.window_days).toBe(30)
    expect((await get('days=5000')).body.window_days).toBe(366)
    const r = await get('days=7&tz=Europe/London')
    expect(r.body.daily).toHaveLength(7)
    expect(r.body.time_zone).toBe('Europe/London')
    expect(h.args).toMatchObject({ p_account_id: 'acc-1', p_time_zone: 'Europe/London' })
  })

  it('adds up rows and names people; automatic uses have no name', async () => {
    h.rows = [
      { day: '2027-01-01', mode: 'suggest', user_id: 'u1', channel: 'whatsapp', provider: 'openai', model: 'm', status: 'ok', calls: 2, prompt_tokens: 1, completion_tokens: 1, total_tokens: 500, wallet_tokens: 500 },
      { day: '2027-01-01', mode: 'auto_reply', user_id: null, channel: 'whatsapp', provider: 'openai', model: 'm', status: 'blocked', calls: 1, prompt_tokens: 0, completion_tokens: 0, total_tokens: 0, wallet_tokens: 0 },
    ]
    const r = await get('days=3')
    expect(r.body.totals).toMatchObject({ calls: 3, tokens: 500, blocked: 1 })
    expect(r.body.byPerson).toEqual(
      expect.arrayContaining([expect.objectContaining({ userId: 'u1', name: 'Asha' }), expect.objectContaining({ userId: null, name: null })]),
    )
  })

  it('500s when the summary fails', async () => {
    h.error = { message: 'boom' }
    expect((await get('')).status).toBe(500)
  })
})
