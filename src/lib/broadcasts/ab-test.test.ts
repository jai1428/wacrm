import { describe, expect, it } from 'vitest'

import { confidence, leaderOf, parseResults, perVersion, rateOf, shuffle, splitAudience, type VariantResult } from './ab-test'

function seeded(seed: number) {
  let s = seed
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648
    return s / 2147483648
  }
}

function v(label: 'A' | 'B' | 'C', delivered: number, replied: number, extra: Partial<VariantResult> = {}): VariantResult {
  return {
    label, broadcastId: label, template: 't', broadcastStatus: 'sent', recipients: delivered, pending: 0,
    sent: delivered, failed: 0, delivered, read: delivered, replied, clicked: 0, converted: 0, ...extra,
  }
}

describe('splitting the audience', () => {
  it('keeps everyone exactly once', () => {
    const people = Array.from({ length: 1000 }, (_, i) => i)
    const { groups, rest } = splitAudience(people, 20, 2, seeded(1))
    expect(groups[0].length).toBe(100)
    expect(groups[1].length).toBe(100)
    expect(rest.length).toBe(800)
    expect(new Set([...groups.flat(), ...rest]).size).toBe(1000)
  })

  it('gives every version someone in a tiny audience', () => {
    const { groups, rest } = splitAudience([1, 2, 3, 4, 5], 10, 3, seeded(2))
    expect(groups.map((g) => g.length)).toEqual([1, 1, 1])
    expect(rest.length).toBe(2)
  })

  it('shuffles without losing anyone', () => {
    const out = shuffle([1, 2, 3, 4, 5, 6], seeded(3))
    expect([...out].sort()).toEqual([1, 2, 3, 4, 5, 6])
  })

  it('works out people per version', () => {
    expect(perVersion(1000, 20, 2)).toBe(100)
    expect(perVersion(423, 20, 3)).toBe(28)
    expect(perVersion(0, 20, 2)).toBe(1)
  })
})

describe('results', () => {
  it('says how sure a difference is', () => {
    expect(confidence(30, 100, 10, 100)).toBeGreaterThanOrEqual(99)
    expect(confidence(11, 100, 10, 100)).toBeLessThan(70)
    expect(confidence(0, 0, 1, 10)).toBe(0)
    expect(confidence(5, 10, 5, 10)).toBe(50)
  })

  it('finds the leader with lift and confidence', () => {
    const l = leaderOf([v('A', 200, 20), v('B', 200, 40), v('C', 200, 25)], 'replies')!
    expect(l.label).toBe('B')
    expect(l.lift).toBeCloseTo(0.6)
    expect(l.confidence).toBeGreaterThan(90)
    expect(l.tie).toBe(false)
  })

  it('handles ties, single versions and no data', () => {
    expect(leaderOf([v('A', 100, 10), v('B', 100, 10)], 'replies')!.tie).toBe(true)
    expect(leaderOf([v('A', 100, 10), v('B', 0, 0)], 'replies')!.confidence).toBeNull()
    expect(leaderOf([v('A', 0, 0)], 'replies')).toBeNull()
  })

  it('uses the chosen measure', () => {
    const a = v('A', 100, 30, { read: 50 })
    const b = v('B', 100, 10, { read: 90 })
    expect(leaderOf([a, b], 'replies')!.label).toBe('A')
    expect(leaderOf([a, b], 'reads')!.label).toBe('B')
    expect(rateOf(b, 'reads')).toBeCloseTo(0.9)
  })

  it('parses the server answer', () => {
    expect(parseResults(null)).toBeNull()
    const p = parseResults({ holdouts: '5', variants: [{ label: 'A', delivered: '3' }, { label: 'rest' }] })!
    expect(p.holdouts).toBe(5)
    expect(p.variants).toHaveLength(1)
    expect(p.variants[0].delivered).toBe(3)
  })
})
