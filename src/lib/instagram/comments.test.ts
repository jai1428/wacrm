import { describe, expect, it } from 'vitest'
import { fillCommentReply, matchCommentRule, normalizeKeywords, parseInstagramComments } from './webhook'

const ACCOUNT = '17841400000000001'

describe('parseInstagramComments', () => {
  it('reads a comment and skips our own replies and other fields', () => {
    const events = parseInstagramComments({
      object: 'instagram',
      entry: [
        {
          id: ACCOUNT,
          time: 1766745000,
          changes: [
            {
              field: 'comments',
              value: {
                id: '17865799348089039',
                text: 'Price please?',
                from: { id: '232323', username: 'priya.k' },
                media: { id: '18000000000000001', media_product_type: 'REELS' },
              },
            },
            { field: 'comments', value: { id: '2', text: 'Thanks!', from: { id: ACCOUNT, username: 'shop' } } },
            { field: 'mentions', value: { comment_id: '3' } },
          ],
        },
      ],
    })
    expect(events).toEqual([
      {
        accountIgId: ACCOUNT,
        commentId: '17865799348089039',
        parentId: null,
        mediaId: '18000000000000001',
        mediaType: 'REELS',
        fromId: '232323',
        fromUsername: 'priya.k',
        text: 'Price please?',
        sentAt: new Date(1766745000 * 1000).toISOString(),
      },
    ])
  })
})

describe('matchCommentRule', () => {
  const rules = [
    { id: 'post', keywords: ['link'], media_id: 'm1', is_active: true },
    { id: 'price', keywords: ['price', 'कीमत'], media_id: null, is_active: true },
    { id: 'off', keywords: [], media_id: null, is_active: false },
    { id: 'any', keywords: [], media_id: null, is_active: true },
  ]

  it('matches keywords as whole words, ignoring case and punctuation', () => {
    expect(matchCommentRule(rules, { text: 'PRICE?', mediaId: 'm9' })?.id).toBe('price')
    expect(matchCommentRule(rules, { text: 'इसकी कीमत क्या है', mediaId: null })?.id).toBe('price')
    expect(matchCommentRule(rules, { text: 'priceless', mediaId: null })?.id).toBe('any')
  })

  it('limits a rule to its post and skips switched-off rules', () => {
    expect(matchCommentRule(rules, { text: 'send link', mediaId: 'm1' })?.id).toBe('post')
    expect(matchCommentRule(rules, { text: 'send link', mediaId: 'm2' })?.id).toBe('any')
    expect(matchCommentRule(rules.slice(0, 3), { text: 'hello', mediaId: null })).toBeNull()
  })
})

describe('helpers', () => {
  it('cleans keywords and fills the username', () => {
    expect(normalizeKeywords([' Price ', 'price', '', 'LINK'])).toEqual(['price', 'link'])
    expect(fillCommentReply('Thanks {username}! Check your DMs.', 'priya.k')).toBe('Thanks @priya.k! Check your DMs.')
    expect(fillCommentReply('Thanks {username}!', null)).toBe('Thanks!')
  })
})

describe('parseRuleInput', async () => {
  const { parseRuleInput } = await import('./rules')
  it('accepts a keyword rule with a DM and cleans it', () => {
    const r = parseRuleInput({ name: ' Price DM ', keywords: 'Price, price, कीमत', private_reply: 'Hi {username}, here is the price list.', media_id: '18000000000000001', media_label: 'Diwali reel' })
    expect(r).toEqual({
      ok: true,
      value: {
        channel: 'instagram',
        name: 'Price DM',
        keywords: ['price', 'कीमत'],
        match_type: 'keywords',
        intents: [],
        media_id: '18000000000000001',
        media_label: 'Diwali reel',
        public_reply: null,
        private_reply: 'Hi {username}, here is the price list.',
        is_active: true,
      },
    })
  })
  it('needs a name and at least one reply, and a DM under 1,000 bytes', () => {
    expect(parseRuleInput({ public_reply: 'x' })).toEqual({ ok: false, error: 'name_required' })
    expect(parseRuleInput({ name: 'x' })).toEqual({ ok: false, error: 'reply_required' })
    expect(parseRuleInput({ name: 'x', private_reply: 'क'.repeat(400) })).toEqual({ ok: false, error: 'private_too_long' })
    expect(parseRuleInput({ name: 'x', public_reply: 'ok', media_id: 'not-an-id' })).toMatchObject({ ok: true, value: { media_id: null } })
  })
})
