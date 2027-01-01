import { describe, expect, it } from 'vitest'

import { buildUsageReport, csvField, type SummaryRow } from './usage-report'

const row = (over: Partial<SummaryRow>): SummaryRow => ({
  day: '2027-01-01',
  mode: 'auto_reply',
  user_id: null,
  channel: 'whatsapp',
  provider: 'openai',
  model: 'gpt-5.4-mini',
  status: 'ok',
  calls: 1,
  prompt_tokens: 0,
  completion_tokens: 0,
  total_tokens: 0,
  wallet_tokens: 0,
  ...over,
})

describe('buildUsageReport', () => {
  it('adds up tools, people, channels, models and days', () => {
    const r = buildUsageReport(
      [
        row({ calls: 3, prompt_tokens: 900, completion_tokens: 300, total_tokens: 1200, wallet_tokens: 1200 }),
        row({ mode: 'suggest', user_id: 'u1', calls: '2', total_tokens: '650', wallet_tokens: '650', channel: 'instagram' }),
        row({ mode: 'suggest', user_id: 'u1', status: 'failed', calls: 1, model: 'gpt-5.4-mini' }),
        row({ mode: 'translate', user_id: 'u2', status: 'blocked', calls: 1, provider: null, model: null, channel: null, day: '2027-01-02' }),
      ],
      ['2026-12-31', '2027-01-01', '2027-01-02'],
    )
    expect(r.totals).toMatchObject({ calls: 7, tokens: 1850, walletTokens: 1850, failed: 1, blocked: 1, promptTokens: 900, completionTokens: 300 })
    expect(r.byFeature.map((f) => f.feature)).toEqual(['auto_reply', 'suggest', 'translate'])
    expect(r.byFeature[1]).toMatchObject({ calls: 3, tokens: 650, failed: 1 })
    expect(r.byPerson.find((p) => p.userId === null)).toMatchObject({ calls: 3, tokens: 1200 })
    expect(r.byPerson.find((p) => p.userId === 'u2')).toMatchObject({ blocked: 1 })
    expect(r.byChannel.find((c) => c.channel === 'none')).toMatchObject({ calls: 1 })
    expect(r.byModel).toHaveLength(1)
    expect(r.daily).toEqual([
      { date: '2026-12-31', tokens: 0, calls: 0 },
      { date: '2027-01-01', tokens: 1850, calls: 5 },
      // Blocked uses aren't in the daily use chart.
      { date: '2027-01-02', tokens: 0, calls: 0 },
    ])
  })
})

describe('csvField', () => {
  it('quotes and guards formulas', () => {
    expect(csvField('a,b')).toBe('"a,b"')
    expect(csvField('say "hi"')).toBe('"say ""hi"""')
    expect(csvField('=SUM(A1)')).toBe("'=SUM(A1)")
    expect(csvField(null)).toBe('')
    expect(csvField(12)).toBe('12')
  })
})
