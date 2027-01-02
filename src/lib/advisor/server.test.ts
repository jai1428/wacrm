import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'

const config = { provider: 'openai', model: 'gpt-test', billing: 'metawox', apiKey: 'x' }
const mocks = vi.hoisted(() => ({
  loadAiConfig: vi.fn(),
  hasAiBalance: vi.fn(),
  checkAiUse: vi.fn(),
  generateAndRecord: vi.fn(),
}))
vi.mock('@/lib/ai/config', () => ({ loadAiConfig: mocks.loadAiConfig }))
vi.mock('@/lib/wallets/server', () => ({ hasAiBalance: mocks.hasAiBalance }))
vi.mock('@/lib/ai/controls-server', () => ({ checkAiUse: mocks.checkAiUse, generateAndRecord: mocks.generateAndRecord }))

import { answerQuestion, writeAdvice, writeWeeklyAdvice } from './server'

/** Team report with waiting leads, so there are findings to write about. */
const TEAM = {
  replyTargetMinutes: 15,
  members: [{ userId: 'u1', name: 'Asha', untouched: 6, followUpsOverdue: 1, answered: 0 }],
  unassigned: null,
}

function fakeDb(opts: { reports?: Record<string, unknown>; facts?: Record<string, unknown> | null } = {}) {
  const inserted: { table: string; row: unknown }[] = []
  const rpc = vi.fn(async (_fn: string, args: { p_kind: string; p_user?: string }): Promise<{ data: unknown; error: { message: string } | null }> => ({ data: opts.reports?.[args.p_kind] ?? null, error: null }))
  const from = (table: string) => {
    let payload: unknown = null
    const b: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'in', 'order', 'limit']) b[m] = () => b
    b.insert = (row: unknown) => {
      payload = row
      inserted.push({ table, row })
      return b
    }
    const result = () => {
      if (table === 'accounts') return { data: { name: 'Acme' } }
      if (table === 'advisor_reports' && payload) return { data: { id: 'r1', created_at: '2027-01-02T10:00:00Z', ...(payload as object) }, error: null }
      if (table === 'advisor_reports') return { data: opts.facts === null ? null : { id: 'r1', facts: opts.facts ?? { leads: 3 } } }
      if (table === 'profiles') return { data: [{ user_id: 'owner', account_role: 'owner' }, { user_id: 'admin', account_role: 'admin' }] }
      if (table === 'advisor_settings') return { data: { time_zone: 'Asia/Kolkata', locale: 'hi' } }
      return { data: null, error: null }
    }
    b.maybeSingle = async () => result()
    b.single = async () => result()
    b.then = (ok: (v: unknown) => unknown) => Promise.resolve(result()).then(ok)
    return b
  }
  return { db: { rpc, from } as unknown as SupabaseClient, inserted, rpc }
}

const args = {
  accountId: 'a1', viewerId: 'owner', requestedBy: 'owner', role: 'owner' as const,
  from: '2026-12-01', to: '2026-12-30', timeZone: 'Asia/Kolkata', locale: 'en',
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.loadAiConfig.mockResolvedValue(config)
  mocks.hasAiBalance.mockResolvedValue(true)
  mocks.checkAiUse.mockResolvedValue({ ok: true })
})

describe('writeAdvice', () => {
  it('saves quick checks when AI is not set up', async () => {
    mocks.loadAiConfig.mockResolvedValue(null)
    const { db, inserted } = fakeDb({ reports: { team: TEAM } })
    const report = await writeAdvice(db, args)
    expect(report.ai).toBe(false)
    expect(report.aiSkipped).toBe('no_ai')
    expect(report.tips.map((t) => t.signal)).toEqual(['untouched_leads', 'overdue_follow_ups'])
    expect(mocks.generateAndRecord).not.toHaveBeenCalled()
    const row = inserted[0].row as { facts: { workspace: string }; created_by: string }
    expect(row.facts.workspace).toBe('Acme')
    expect(row.created_by).toBe('owner')
  })

  it('does not call AI when the wallet is empty or a limit blocks it', async () => {
    mocks.hasAiBalance.mockResolvedValue(false)
    expect((await writeAdvice(fakeDb({ reports: { team: TEAM } }).db, args)).aiSkipped).toBe('no_balance')
    mocks.hasAiBalance.mockResolvedValue(true)
    mocks.checkAiUse.mockResolvedValue({ ok: false, code: 'cap', message: 'limit' })
    expect((await writeAdvice(fakeDb({ reports: { team: TEAM } }).db, args)).aiSkipped).toBe('blocked')
    expect(mocks.generateAndRecord).not.toHaveBeenCalled()
  })

  it('uses the AI\'s picks and still lists urgent findings it left out', async () => {
    mocks.generateAndRecord.mockResolvedValue({
      text: JSON.stringify({ summary: 'Leads are waiting.', tips: [{ signal: 'overdue_follow_ups', title: 'Call back', advice: 'Call them today.' }] }),
      usage: null,
    })
    const { db } = fakeDb({ reports: { team: TEAM } })
    const report = await writeAdvice(db, args)
    expect(report.ai).toBe(true)
    expect(report.summary).toBe('Leads are waiting.')
    expect(report.tips).toEqual([
      { signal: 'overdue_follow_ups', title: 'Call back', advice: 'Call them today.' },
      { signal: 'untouched_leads' },
    ])
    const [, ctx] = mocks.generateAndRecord.mock.calls[0]
    expect(ctx).toMatchObject({ accountId: 'a1', feature: 'advisor', userId: 'owner', role: 'owner' })
  })

  it('falls back to quick checks when the AI answer is unusable or the call fails', async () => {
    mocks.generateAndRecord.mockResolvedValue({ text: 'Sorry, I cannot.', usage: null })
    expect((await writeAdvice(fakeDb({ reports: { team: TEAM } }).db, args))).toMatchObject({ ai: false, aiSkipped: 'failed' })
    mocks.generateAndRecord.mockRejectedValue(new Error('timeout'))
    const r = await writeAdvice(fakeDb({ reports: { team: TEAM } }).db, args)
    expect(r).toMatchObject({ ai: false, aiSkipped: 'failed' })
    expect(r.tips.length).toBe(2)
  })

  it('keeps going when a report fails', async () => {
    mocks.loadAiConfig.mockResolvedValue(null)
    const { db, rpc } = fakeDb({ reports: { team: TEAM } })
    rpc.mockImplementation(async (_fn: string, a: { p_kind: string }) =>
      a.p_kind === 'team' ? { data: TEAM, error: null } : { data: null, error: { message: 'boom' } },
    )
    const report = await writeAdvice(db, args)
    expect(report.signals.length).toBe(2)
  })

  it('reads template results over at least 30 days', async () => {
    mocks.loadAiConfig.mockResolvedValue(null)
    const { db, rpc } = fakeDb()
    await writeAdvice(db, { ...args, from: '2026-12-24', to: '2026-12-30' })
    const call = rpc.mock.calls.find((c) => (c[1] as { p_kind: string }).p_kind === 'templates')
    expect(call?.[1]).toMatchObject({ p_from: '2026-12-01', p_to: '2026-12-30', p_user: 'owner' })
  })
})

describe('writeWeeklyAdvice', () => {
  it('covers the last 7 full days as the owner, in the saved language, and notifies owners and admins', async () => {
    mocks.loadAiConfig.mockResolvedValue(null)
    const { db, inserted, rpc } = fakeDb({ reports: { team: TEAM } })
    const report = await writeWeeklyAdvice(db, 'a1')
    expect(report).not.toBeNull()
    const saved = inserted.find((i) => i.table === 'advisor_reports')?.row as { created_by: null; locale: string; period_from: string; period_to: string }
    expect(saved.created_by).toBeNull()
    expect(saved.locale).toBe('hi')
    const days = (Date.parse(saved.period_to) - Date.parse(saved.period_from)) / 86_400_000 + 1
    expect(days).toBe(7)
    expect(rpc.mock.calls[0][1].p_user).toBe('owner')
    const notes = inserted.find((i) => i.table === 'notifications')?.row as { user_id: string; type: string }[]
    expect(notes.map((n) => n.user_id)).toEqual(['owner', 'admin'])
    expect(notes[0].type).toBe('advisor')
  })
})

describe('answerQuestion', () => {
  const q = { accountId: 'a1', userId: 'owner', role: 'owner' as const, reportId: 'r1', question: 'Kitne leads?', history: [] }

  it('answers from the saved numbers', async () => {
    mocks.generateAndRecord.mockResolvedValue({ text: ' 3 leads aaye. ', usage: null })
    const res = await answerQuestion(fakeDb({ facts: { leads: 3 } }).db, q)
    expect(res).toEqual({ ok: true, answer: '3 leads aaye.' })
    const [, , gen] = mocks.generateAndRecord.mock.calls[0]
    expect(gen.systemPrompt).toContain('"leads":3')
  })

  it('says why it cannot answer', async () => {
    expect(await answerQuestion(fakeDb({ facts: null }).db, q)).toEqual({ ok: false, reason: 'no_advice' })
    mocks.loadAiConfig.mockResolvedValue(null)
    expect(await answerQuestion(fakeDb().db, q)).toEqual({ ok: false, reason: 'no_ai' })
    mocks.loadAiConfig.mockResolvedValue(config)
    mocks.checkAiUse.mockResolvedValue({ ok: false, code: 'cap', message: 'Monthly limit reached' })
    expect(await answerQuestion(fakeDb().db, q)).toEqual({ ok: false, reason: 'blocked', message: 'Monthly limit reached' })
  })
})
