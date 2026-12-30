import { describe, expect, it } from 'vitest'

import { matchCommentRule } from '@/lib/instagram/webhook'
import { dmLength, parseRuleInput } from '@/lib/instagram/rules'
import {
  BUYING_INTENTS,
  fillWaLink,
  findRefCode,
  handoffCode,
  handoffUrl,
  intentMessages,
  isBuyingIntent,
  parseIntent,
  refTag,
  WA_LINK_ROOM,
} from './intent'

describe('parseIntent', () => {
  it('reads JSON, fenced JSON and a bare word', () => {
    expect(parseIntent('{"intent": "price"}')).toBe('price')
    expect(parseIntent('```json\n{"intent":"BUY"}\n```')).toBe('buy')
    expect(parseIntent('info')).toBe('info')
  })
  it('returns null for anything it does not know', () => {
    expect(parseIntent('{"intent": "maybe"}')).toBeNull()
    expect(parseIntent('no idea')).toBeNull()
    expect(parseIntent('{broken')).toBeNull()
  })
})

describe('intentMessages', () => {
  it('sends the comment with a short piece of the post', () => {
    const [m] = intentMessages('  kitne ka hai?  ', 'New kurtis\nall sizes '.repeat(50))
    expect(m.role).toBe('user')
    expect(m.content).toContain('Comment: kitne ka hai?')
    expect(m.content.indexOf('Post: ')).toBe(0)
    expect(m.content.length).toBeLessThan(400)
  })
  it('leaves the post out when there is no caption', () => {
    expect(intentMessages('dm', null)[0].content.startsWith('Comment: dm')).toBe(true)
  })
})

describe('buying intent', () => {
  it('is buy, price and info', () => {
    expect([...BUYING_INTENTS]).toEqual(['buy', 'price', 'info'])
    expect(isBuyingIntent('price')).toBe(true)
    expect(isBuyingIntent('praise')).toBe(false)
    expect(isBuyingIntent(null)).toBe(false)
  })
})

describe('hand-off codes and links', () => {
  it('makes six-character codes without look-alike characters', () => {
    for (let i = 0; i < 200; i++) expect(handoffCode()).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/)
  })

  it('puts the first message and the reference in the wa.me link', () => {
    const url = handoffUrl('+91 98000 00000', 'Hi, price please', 'K7M2QX')
    expect(url.startsWith('https://wa.me/919800000000?text=')).toBe(true)
    expect(decodeURIComponent(url.split('text=')[1])).toBe('Hi, price please (Ref K7M2QX)')
    expect(decodeURIComponent(handoffUrl('919800000000', '', 'K7M2QX').split('text=')[1])).toContain('(Ref K7M2QX)')
  })

  it('keeps the whole link within the room a DM leaves for it', () => {
    const url = handoffUrl('919800000000', 'x'.repeat(200), 'K7M2QX')
    // 200 characters is the longest first message settings allow; plain ASCII here.
    expect(url.length).toBeLessThan(WA_LINK_ROOM + 60)
  })

  it('finds the reference in a WhatsApp message, in any case', () => {
    expect(findRefCode(`Hi! I saw your post ${refTag('K7M2QX')}`)).toBe('K7M2QX')
    expect(findRefCode('hello (ref: k7m2qx) thanks')).toBe('K7M2QX')
    expect(findRefCode('(Ref K7M2Q)')).toBeNull()
    expect(findRefCode(null)).toBeNull()
  })

  it('fills {whatsapp_link}, or drops it when there is no number', () => {
    expect(fillWaLink('Chat here: {whatsapp_link}', 'https://wa.me/1')).toBe('Chat here: https://wa.me/1')
    expect(fillWaLink('Chat here {whatsapp_link} soon', null)).toBe('Chat here soon')
    expect(fillWaLink('No link', 'https://wa.me/1')).toBe('No link')
  })
})

describe('intent rules', () => {
  const rules = [
    { id: 'kw', keywords: ['price'], media_id: null, is_active: true },
    { id: 'buyers', keywords: [], media_id: null, is_active: true, match_type: 'intent', intents: [] },
    { id: 'complaints', keywords: [], media_id: null, is_active: true, match_type: 'intent', intents: ['complaint'] },
  ]

  it('fires on the AI tag, defaulting to buying intent', () => {
    expect(matchCommentRule(rules, { text: 'kitne ka hai', mediaId: null, intent: 'price' })?.id).toBe('buyers')
    expect(matchCommentRule(rules, { text: 'worst service', mediaId: null, intent: 'complaint' })?.id).toBe('complaints')
    expect(matchCommentRule(rules, { text: 'love it', mediaId: null, intent: 'praise' })).toBeNull()
  })

  it('never fires on an untagged comment, and keyword rules still come first', () => {
    expect(matchCommentRule(rules, { text: 'kitne ka hai', mediaId: null, intent: null })).toBeNull()
    expect(matchCommentRule(rules, { text: 'price?', mediaId: null, intent: 'price' })?.id).toBe('kw')
  })

  it('saves intent rules without keywords and only known intents', () => {
    const parsed = parseRuleInput({
      name: 'Buyers',
      match_type: 'intent',
      intents: ['buy', 'price', 'nonsense', 'buy'],
      keywords: 'ignored',
      private_reply: 'Chat with us on WhatsApp: {whatsapp_link}',
    })
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.value.match_type).toBe('intent')
      expect(parsed.value.intents).toEqual(['buy', 'price'])
      expect(parsed.value.keywords).toEqual([])
    }
    const kw = parseRuleInput({ name: 'Words', keywords: 'price', public_reply: 'Sent you a DM' })
    expect(kw.ok && kw.value.match_type).toBe('keywords')
    expect(kw.ok && kw.value.intents).toEqual([])
  })

  it('leaves room in an Instagram DM for the link', () => {
    expect(dmLength('Hi {whatsapp_link}')).toBe(3 + WA_LINK_ROOM)
    const long = `${'a'.repeat(1000 - WA_LINK_ROOM + 1)}{whatsapp_link}`
    expect(parseRuleInput({ name: 'Too long', private_reply: long })).toEqual({ ok: false, error: 'private_too_long' })
  })
})
