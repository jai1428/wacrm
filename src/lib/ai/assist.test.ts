import { describe, expect, it } from 'vitest'
import { briefMessages, leadTemperature, parseBrief, parseSuggestions } from './assist'

describe('parseSuggestions', () => {
  it('reads three labelled replies, the language and the unsure flag', () => {
    const out = parseSuggestions(
      '```json\n{"language":"Hinglish","unsure":false,"replies":[{"label":"Answer","text":"Ji, 5 HP motor available hai."},{"label":"Ask quantity","text":"Kitne pieces chahiye aapko?"},{"label":"Offer a call","text":"Kya main aapko abhi call karun?"}]}\n```',
    )
    expect(out).toEqual({
      language: 'Hinglish',
      unsure: false,
      replies: [
        { label: 'Answer', text: 'Ji, 5 HP motor available hai.' },
        { label: 'Ask quantity', text: 'Kitne pieces chahiye aapko?' },
        { label: 'Offer a call', text: 'Kya main aapko abhi call karun?' },
      ],
    })
  })

  it('drops empty and duplicate replies, keeps at most three', () => {
    const out = parseSuggestions(
      JSON.stringify({ unsure: true, replies: [{ text: 'A' }, { text: 'a' }, { text: '' }, 'B', { text: 'C' }, { text: 'D' }] }),
    )
    expect(out?.replies.map((r) => r.text)).toEqual(['A', 'B', 'C'])
    expect(out?.unsure).toBe(true)
  })

  it('turns a plain-text answer into one reply, and nothing into null', () => {
    expect(parseSuggestions('Sure, we deliver to Kolkata.')?.replies).toEqual([{ label: '', text: 'Sure, we deliver to Kolkata.' }])
    expect(parseSuggestions('   ')).toBeNull()
    expect(parseSuggestions('{"replies": []}')).toBeNull()
  })
})

describe('parseBrief', () => {
  it('reads and bounds every field', () => {
    const b = parseBrief(
      'Here: {"intent":"pricing","sentiment":"Positive","score":"87.6","summary":["Wants 200 V-belts","Delivery to Howrah by Friday","Price not shared yet","extra"],"next_step":"Send the price list and offer a call.","language":"Hinglish 🙂"}',
    )
    expect(b).toEqual({
      intent: 'Pricing',
      sentiment: 'positive',
      score: 88,
      summary: ['Wants 200 V-belts', 'Delivery to Howrah by Friday', 'Price not shared yet'],
      nextStep: 'Send the price list and offer a call.',
      language: 'Hinglish',
    })
  })

  it('falls back safely on odd values', () => {
    expect(parseBrief('{"intent":"buying stuff","sentiment":"angry","score":250,"summary":"One line"}')).toEqual({
      intent: 'Other',
      sentiment: 'neutral',
      score: 100,
      summary: ['One line'],
      nextStep: null,
      language: null,
    })
    expect(parseBrief('no json')).toBeNull()
  })
})

describe('helpers', () => {
  it('maps scores to hot, warm and cold', () => {
    expect([90, 70, 69, 40, 39, 0].map(leadTemperature)).toEqual(['hot', 'hot', 'warm', 'warm', 'cold', 'cold'])
  })

  it('builds one transcript message with roles', () => {
    const [m] = briefMessages([
      { role: 'user', content: 'Price?' },
      { role: 'assistant', content: 'Rs 500' },
    ])
    expect(m.content).toContain('Customer: Price?\nBusiness: Rs 500')
  })
})
