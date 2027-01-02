import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'

import { runDueBroadcasts, type DueBroadcast } from './runner'
import { nextOccurrence, scheduleProblem, toLocalInput } from './schedule'

const db = {} as SupabaseClient

describe('picking a time', () => {
  it('finds the next weekday and hour in a time zone', () => {
    // Sat 2 Jan 2027 16:00 India. Next Tuesday 11:00 India = Tue 5 Jan 05:30 UTC.
    const now = new Date('2027-01-02T10:30:00Z')
    expect(nextOccurrence(2, 11, 'Asia/Kolkata', now).toISOString()).toBe('2027-01-05T05:30:00.000Z')
    // Saturday 18:00 India is later today.
    expect(nextOccurrence(6, 18, 'Asia/Kolkata', now).toISOString()).toBe('2027-01-02T12:30:00.000Z')
    // Saturday 16:00 India is now, too soon: a week later.
    expect(nextOccurrence(6, 16, 'Asia/Kolkata', now).toISOString()).toBe('2027-01-09T10:30:00.000Z')
    // New York (whole-hour offset).
    expect(nextOccurrence(1, 9, 'America/New_York', now).toISOString()).toBe('2027-01-04T14:00:00.000Z')
  })

  it('checks the chosen time', () => {
    const now = new Date('2027-01-02T10:00:00Z')
    expect(scheduleProblem(null, now)).toBe('missing')
    expect(scheduleProblem(new Date('x'), now)).toBe('missing')
    expect(scheduleProblem(new Date('2027-01-02T10:01:00Z'), now)).toBe('past')
    expect(scheduleProblem(new Date('2027-03-10T10:00:00Z'), now)).toBe('tooFar')
    expect(scheduleProblem(new Date('2027-01-02T11:00:00Z'), now)).toBeNull()
  })

  it('formats for a datetime input', () => {
    expect(toLocalInput(new Date(2027, 0, 5, 9, 7))).toBe('2027-01-05T09:07')
  })
})

describe('runner', () => {
  const b = (id: string): DueBroadcast => ({ id, account_id: 'a', status: 'sending', scheduled_at: null })

  it('keeps sending slices until nothing is due', async () => {
    let left = 3
    const find = vi.fn(async () => (left > 0 ? [b('x')] : []))
    const slice = vi.fn(async () => {
      left--
      return left > 0 ? ('sent' as const) : ('done' as const)
    })
    const r = await runDueBroadcasts(db, { budgetMs: 60_000, find, slice })
    expect(slice).toHaveBeenCalledTimes(3)
    expect(r).toEqual({ broadcasts: 1, slices: 2, failedToStart: 0 })
  })

  it('stops when every due broadcast is busy', async () => {
    const find = vi.fn(async () => [b('x'), b('y')])
    const slice = vi.fn(async () => 'busy' as const)
    const r = await runDueBroadcasts(db, { budgetMs: 60_000, find, slice })
    expect(find).toHaveBeenCalledTimes(1)
    expect(r.broadcasts).toBe(0)
  })

  it('respects the time budget', async () => {
    let t = 0
    const now = () => new Date(t)
    const find = vi.fn(async () => [b('x')])
    const slice = vi.fn(async () => {
      t += 20_000
      return 'sent' as const
    })
    await runDueBroadcasts(db, { budgetMs: 50_000, now, find, slice })
    expect(slice).toHaveBeenCalledTimes(3)
  })

  it('counts broadcasts that could not start and carries on after an error', async () => {
    let round = 0
    const find = vi.fn(async () => (round++ === 0 ? [b('bad'), b('boom'), b('ok')] : []))
    const slice = vi.fn(async (_db: SupabaseClient, x: DueBroadcast) => {
      if (x.id === 'boom') throw new Error('network')
      return x.id === 'bad' ? ('failed' as const) : ('done' as const)
    })
    const r = await runDueBroadcasts(db, { budgetMs: 60_000, find, slice })
    expect(r.failedToStart).toBe(1)
    expect(r.broadcasts).toBe(2)
  })
})
