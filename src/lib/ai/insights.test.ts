import { describe, expect, it } from 'vitest'

import { insightMessages, parseInsight } from './insights'

describe('parseInsight', () => {
  it('reads clean JSON', () => {
    expect(parseInsight('{"intent":"Pricing","sentiment":"positive","summary":"Asked for 2BHK prices and booked a visit."}')).toEqual({
      intent: 'Pricing',
      sentiment: 'positive',
      summary: 'Asked for 2BHK prices and booked a visit.',
    })
  })

  it('tolerates code fences, odd casing and unknown values', () => {
    expect(parseInsight('```json\n{"intent":"complaint","sentiment":"ANGRY","summary":"  Late   delivery. "}\n```')).toEqual({
      intent: 'Complaint',
      sentiment: 'neutral',
      summary: 'Late delivery.',
    })
    expect(parseInsight('{"intent":"Rockets","sentiment":"negative"}')).toEqual({ intent: 'Other', sentiment: 'negative', summary: null })
  })

  it('returns null without JSON', () => {
    expect(parseInsight('Sorry, I cannot help')).toBeNull()
    expect(parseInsight('{not json}')).toBeNull()
  })
})

describe('insightMessages', () => {
  it('labels who said what in one message', () => {
    const [m] = insightMessages([
      { role: 'user', content: 'Price of 2BHK?' },
      { role: 'assistant', content: '₹45L onwards' },
    ])
    expect(m.role).toBe('user')
    expect(m.content).toContain('Customer: Price of 2BHK?')
    expect(m.content).toContain('Business: ₹45L onwards')
  })
})
