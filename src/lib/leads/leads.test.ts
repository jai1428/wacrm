import { describe, expect, it } from 'vitest'
import { describeEvent, followUpBucket, followUpPresets, leadSourceLabel, toLocalInput } from './leads'

const now = new Date(2026, 11, 23, 15, 0, 0) // Wed 23 Dec 2026, 3 PM local

describe('follow-up buckets', () => {
  it('sorts dates into overdue, today and upcoming', () => {
    expect(followUpBucket(new Date(2026, 11, 22, 18).toISOString(), now)).toBe('overdue')
    expect(followUpBucket(new Date(2026, 11, 23, 11).toISOString(), now)).toBe('overdue')
    expect(followUpBucket(new Date(2026, 11, 23, 18).toISOString(), now)).toBe('today')
    expect(followUpBucket(new Date(2026, 11, 24, 10).toISOString(), now)).toBe('upcoming')
    expect(followUpBucket(null, now)).toBeNull()
  })

  it('offers sensible quick picks', () => {
    const p = followUpPresets(now)
    expect(p.map((x) => x.label)).toEqual(['In 2 hours', 'Tomorrow 10 AM', 'In 3 days', 'Next Monday'])
    expect(p[1].at.getDate()).toBe(24)
    expect(p[1].at.getHours()).toBe(10)
    expect(p[3].at.getDay()).toBe(1)
    expect(p[3].at.getTime()).toBeGreaterThan(now.getTime())
  })

  it('formats for a datetime-local input', () => {
    expect(toLocalInput(new Date(2026, 0, 5, 9, 7).toISOString())).toBe('2026-01-05T09:07')
    expect(toLocalInput(null)).toBe('')
  })
})

describe('history text', () => {
  it('describes events in plain words', () => {
    expect(describeEvent({ kind: 'created', detail: { source: 'whatsapp_ad', ad: 'Diwali offer' } })).toBe(
      'Lead created from Click-to-WhatsApp ad (Diwali offer)',
    )
    expect(describeEvent({ kind: 'disposition', detail: { from: 'New', to: 'Interested' } }, 'Jai')).toBe(
      'Jai set disposition to Interested (was New)',
    )
    expect(describeEvent({ kind: 'note', detail: { text: 'Wants a callback' } }, 'Jai')).toBe('Jai added a note: Wants a callback')
    expect(describeEvent({ kind: 'assigned', detail: { to: 'Sneha' } })).toBe('Assigned to Sneha')
    expect(describeEvent({ kind: 'first_reply', detail: {} }, 'Jai')).toBe('Jai sent the first reply')
    expect(describeEvent({ kind: 'note', detail: { text: 'x' } })).toBe('Added a note: x')
    expect(describeEvent({ kind: 'disposition', detail: { to: null } })).toBe('Cleared the disposition')
    expect(leadSourceLabel('import')).toBe('Imported')
  })
})
