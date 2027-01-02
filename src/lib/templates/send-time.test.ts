import { describe, expect, it } from 'vitest'

import {
  basisOf,
  frequencyAdvice,
  kindStats,
  localDowHour,
  nowAdvice,
  parseSendTime,
  timeAdvice,
  type SlotRow,
} from './send-time'

function grid(fill: (dow: number, hour: number) => Partial<SlotRow>): SlotRow[] {
  const out: SlotRow[] = []
  for (let d = 1; d <= 7; d++)
    for (let h = 0; h < 24; h++)
      out.push({ dow: d, hour: h, sent: 0, delivered: 0, read: 0, replied: 0, incoming: 0, people: 0, ...fill(d, h) })
  return out
}

describe('best time to send', () => {
  it('has no advice without data', () => {
    const slots = grid(() => ({}))
    expect(basisOf(slots)).toBe('none')
    const a = timeAdvice(slots)
    expect(a.windows).toEqual([])
    expect(nowAdvice(a, 1, 10)).toBeNull()
  })

  it('uses customer activity before there are enough sends', () => {
    const slots = grid((d, h) => ({ people: d === 2 && (h === 11 || h === 12) ? 10 : h === 20 ? 1 : 0 }))
    expect(basisOf(slots)).toBe('activity')
    const a = timeAdvice(slots)
    expect(a.basis).toBe('activity')
    expect(a.windows[0]).toMatchObject({ dow: 2, hour: 11 })
    expect(a.bestDays[0]).toBe(2)
    expect(a.bestHours.slice(0, 2).sort()).toEqual([11, 12])
    expect(nowAdvice(a, 2, 12)).toBe('good')
    expect(nowAdvice(a, 5, 3)).toBe('quiet')
  })

  it('uses reply rates once enough messages were delivered', () => {
    // 10 delivered in every slot; Thursday 18-19 gets far more replies.
    const slots = grid((d, h) => ({ delivered: 10, sent: 10, replied: d === 4 && (h === 18 || h === 19) ? 8 : 1, people: 50 }))
    expect(basisOf(slots)).toBe('replies')
    const a = timeAdvice(slots)
    expect(a.windows[0]).toMatchObject({ dow: 4, hour: 18 })
    expect(a.windows[0].lift).toBeGreaterThan(1.5)
    expect(a.bestDays[0]).toBe(4)
    expect(a.bestHours).toContain(18)
  })

  it('suggests windows that do not overlap', () => {
    const slots = grid((d, h) => ({ people: d === 1 && h >= 9 && h <= 13 ? 20 : 1 }))
    const a = timeAdvice(slots)
    const mondays = a.windows.filter((w) => w.dow === 1).map((w) => w.hour).sort((x, y) => x - y)
    for (let i = 1; i < mondays.length; i++) expect(mondays[i] - mondays[i - 1]).toBeGreaterThanOrEqual(2)
  })

  it('reads weekday and hour in a time zone', () => {
    // Sat 2 Jan 2027, 10:30 UTC = 16:00 in India
    expect(localDowHour('Asia/Kolkata', new Date('2027-01-02T10:30:00Z'))).toEqual({ dow: 6, hour: 16 })
    expect(localDowHour('America/New_York', new Date('2027-01-02T03:00:00Z'))).toEqual({ dow: 5, hour: 22 })
  })
})

describe('how often to message', () => {
  it('finds where opt-outs rise', () => {
    const a = frequencyAdvice([
      { bucket: '0', sent: 500, delivered: 480, replied: 100, optOuts: 2 },
      { bucket: '1', sent: 300, delivered: 290, replied: 50, optOuts: 2 },
      { bucket: '2-3', sent: 200, delivered: 190, replied: 30, optOuts: 2 },
      { bucket: '4-6', sent: 100, delivered: 95, replied: 10, optOuts: 6 },
      { bucket: '7+', sent: 50, delivered: 45, replied: 2, optOuts: 8 },
    ])
    expect(a.limit).toBe(4)
    expect(a.rows[0].optOutRate).toBeCloseTo(0.004)
  })

  it('does not guess with small numbers', () => {
    expect(frequencyAdvice([{ bucket: '0', sent: 5, delivered: 5, replied: 1, optOuts: 0 }]).limit).toBeNull()
    expect(
      frequencyAdvice([
        { bucket: '0', sent: 100, delivered: 100, replied: 10, optOuts: 1 },
        { bucket: '7+', sent: 5, delivered: 5, replied: 0, optOuts: 5 },
      ]).limit,
    ).toBeNull()
  })
})

describe('template types', () => {
  it('picks the type that starts the most conversations', () => {
    const { best, list } = kindStats([
      { header: 'none', quickReplies: false, sent: 100, delivered: 100, replied: 10, conversations: 5 },
      { header: 'image', quickReplies: true, sent: 100, delivered: 100, replied: 30, conversations: 20 },
      { header: 'video', quickReplies: false, sent: 10, delivered: 10, replied: 9, conversations: 9 },
    ])
    expect(best?.header).toBe('image')
    expect(list[2].conversationRate).toBeCloseTo(0.9)
    expect(kindStats([{ header: 'none', quickReplies: false, sent: 100, delivered: 100, replied: 10, conversations: 5 }]).best).toBeNull()
  })
})

describe('parsing', () => {
  it('parses safely', () => {
    expect(parseSendTime(null)).toBeNull()
    const p = parseSendTime({ days: 90, sends: '3', slots: [{ dow: 1, hour: '2', people: 4 }], frequency: [{ bucket: '9', sent: 1 }, { bucket: '1', sent: 2 }], kinds: [] })!
    expect(p.sends).toBe(3)
    expect(p.slots[0]).toMatchObject({ dow: 1, hour: 2, people: 4, delivered: 0 })
    expect(p.frequency).toEqual([{ bucket: '1', sent: 2, delivered: 0, replied: 0, optOuts: 0 }])
  })
})
