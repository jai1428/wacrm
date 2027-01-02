import { describe, expect, it } from 'vitest'

import {
  MIN_DELIVERED,
  averages,
  compareGroups,
  gradeOf,
  lengthBucket,
  parsePerformance,
  scoreOf,
  scoreTemplates,
  templateHint,
  templateKind,
  type TemplateStatRow,
} from './performance'

function row(p: Partial<TemplateStatRow>): TemplateStatRow {
  return {
    name: 'offer',
    language: 'en',
    templateId: 't1',
    category: 'Marketing',
    headerType: null,
    buttons: [],
    bodyLength: 100,
    quality: 'GREEN',
    status: 'APPROVED',
    sent: 100,
    failed: 0,
    delivered: 100,
    read: 80,
    replied: 20,
    clicked: 0,
    optOuts: 0,
    converted: 5,
    charged: null,
    costInr: null,
    ...p,
  }
}

describe('template performance helpers', () => {
  it('buckets kind and length', () => {
    expect(templateKind('IMAGE')).toBe('image')
    expect(templateKind('text')).toBe('textHeader')
    expect(templateKind(null)).toBe('text')
    expect(lengthBucket(160)).toBe('short')
    expect(lengthBucket(161)).toBe('medium')
    expect(lengthBucket(501)).toBe('long')
  })

  it('grades scores', () => {
    expect(gradeOf(80)).toBe('excellent')
    expect(gradeOf(60)).toBe('good')
    expect(gradeOf(40)).toBe('fair')
    expect(gradeOf(39)).toBe('poor')
  })

  it('gives no score below the minimum', () => {
    const r = row({ delivered: MIN_DELIVERED - 1, sent: MIN_DELIVERED - 1 })
    expect(scoreOf(r, averages([r]))).toBeNull()
  })

  it('scores a strong template higher than a weak one', () => {
    const strong = row({ name: 'a', replied: 40, converted: 12, read: 95 })
    const weak = row({ name: 'b', replied: 2, converted: 0, read: 40, optOuts: 4 })
    const avg = averages([strong, weak])
    const s = scoreOf(strong, avg)!
    const w = scoreOf(weak, avg)!
    expect(s).toBeGreaterThan(w)
    expect(s).toBeLessThanOrEqual(100)
    expect(w).toBeGreaterThanOrEqual(0)
  })

  it('penalises opt-outs', () => {
    const clean = row({ name: 'a' })
    const noisy = row({ name: 'b', optOuts: 5 })
    const avg = averages([clean, noisy])
    expect(scoreOf(clean, avg)!).toBeGreaterThan(scoreOf(noisy, avg)!)
  })

  it('counts button taps only for templates with quick replies', () => {
    const r = row({ buttons: ['QUICK_REPLY'], clicked: 20 })
    const [s] = scoreTemplates([r])
    expect(s.hasQuickReplies).toBe(true)
    expect(s.rates.click).toBeCloseTo(0.2)
    const [n] = scoreTemplates([row({ buttons: ['URL'], clicked: 0 })])
    expect(n.rates.click).toBeNull()
  })

  it('ranks, ties share a rank, unscored last', () => {
    const list = scoreTemplates([
      row({ name: 'small', delivered: 5, sent: 5, read: 5, replied: 5 }),
      row({ name: 'a' }),
      row({ name: 'b' }),
      row({ name: 'c', replied: 40, converted: 10 }),
    ])
    expect(list[0].name).toBe('c')
    expect(list[0].rank).toBe(1)
    expect(list[1].rank).toBe(2)
    expect(list[2].rank).toBe(2)
    expect(list[3].name).toBe('small')
    expect(list[3].rank).toBeNull()
    expect(list[3].score).toBeNull()
  })

  it('works out cost per reply and per message', () => {
    const [s] = scoreTemplates([row({ costInr: 50, charged: 100, replied: 20 })])
    expect(s.costPerReply).toBe(2.5)
    expect(s.costPerMessage).toBe(0.5)
  })

  it('compares groups', () => {
    const list = scoreTemplates([
      row({ name: 'a', category: 'Marketing', replied: 10 }),
      row({ name: 'b', category: 'Utility', replied: 40, delivered: 200, sent: 200, read: 150 }),
      row({ name: 'c', category: 'Marketing', replied: 30 }),
    ])
    const groups = compareGroups(list, 'category')
    expect(groups.map((g) => g.key)).toEqual(['marketing', 'utility'])
    expect(groups[0].templates).toBe(2)
    expect(groups[0].replyRate).toBeCloseTo(0.2)
    expect(groups[1].replyRate).toBeCloseTo(0.2)
    const buttons = compareGroups(scoreTemplates([row({ buttons: ['URL'] }), row({ name: 'x', buttons: [] })]), 'buttons')
    expect(buttons.map((g) => g.key).sort()).toEqual(['linkButtons', 'noButtons'])
  })

  it('makes a picking hint', () => {
    const list = scoreTemplates([
      row({ name: 'good', replied: 40 }),
      row({ name: 'poor', replied: 5 }),
      row({ name: 'new', delivered: 3, sent: 3, read: 3, replied: 1, converted: 0 }),
    ])
    const good = templateHint(list, { name: 'good', language: 'en' })!
    expect(good.kind).toBe('better')
    expect(good.times).toBeGreaterThan(1.2)
    expect(templateHint(list, { name: 'poor', language: 'en' })!.kind).toBe('worse')
    expect(templateHint(list, { name: 'new', language: 'en' })).toBeNull()
    expect(templateHint(list, { name: 'missing', language: 'en' })).toBeNull()
  })

  it('matches a hint by name when language is unknown', () => {
    const list = scoreTemplates([row({ name: 'x', language: null, replied: 40 }), row({ name: 'y', replied: 5 })])
    expect(templateHint(list, { name: 'x', language: 'hi' })?.kind).toBe('better')
  })

  it('parses the server answer safely', () => {
    expect(parsePerformance(null)).toBeNull()
    expect(parsePerformance({ templates: 'no' })).toBeNull()
    const p = parsePerformance({
      from: '2026-12-01',
      to: '2026-12-31',
      showCost: true,
      templates: [{ name: 'a', sent: '4', buttons: ['QUICK_REPLY', 5], costInr: null, charged: 2 }],
    })!
    expect(p.showCost).toBe(true)
    expect(p.templates[0].sent).toBe(4)
    expect(p.templates[0].buttons).toEqual(['QUICK_REPLY'])
    expect(p.templates[0].costInr).toBeNull()
    expect(p.templates[0].charged).toBe(2)
    expect(p.templates[0].language).toBeNull()
  })
})
