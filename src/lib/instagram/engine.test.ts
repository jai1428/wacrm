import { describe, expect, it } from 'vitest'
import { buttonsToInstagram, listToInstagram, mediaToInstagram, rowForPart, splitForInstagram } from './engine'
import { instagramTriggers } from './inbound'

const bytes = (s: string) => new TextEncoder().encode(s).length

describe('splitForInstagram', () => {
  it('keeps short text as one message', () => {
    expect(splitForInstagram('  Hello  ')).toEqual(['Hello'])
    expect(splitForInstagram('   ')).toEqual([])
  })

  it('splits long text at sentence or paragraph ends, each under 1,000 bytes', () => {
    const para = 'हमारे पास यह कुर्ता नीले और हरे रंग में है। '.repeat(20)
    const parts = splitForInstagram(`${para}\n\n${para}`)
    expect(parts.length).toBeGreaterThan(1)
    for (const p of parts) expect(bytes(p)).toBeLessThanOrEqual(1000)
    expect(parts.join(' ').replace(/\s+/g, ' ')).toBe(`${para}\n\n${para}`.trim().replace(/\s+/g, ' '))
  })

  it('cuts text with no spaces at the byte limit', () => {
    const parts = splitForInstagram('a'.repeat(2500))
    expect(parts.map((p) => p.length)).toEqual([1000, 1000, 500])
  })
})

describe('buttons and lists on Instagram', () => {
  it('turns reply buttons into quick replies under the text', () => {
    const out = buttonsToInstagram({
      headerText: 'Sharma Traders',
      bodyText: 'What would you like to do?',
      buttons: [
        { id: 'visit', title: 'Book a site visit now' },
        { id: 'price', title: 'Price list' },
      ],
    })
    expect(out).toEqual([
      {
        kind: 'text',
        text: 'Sharma Traders\n\nWhat would you like to do?',
        quickReplies: [
          { title: 'Book a site visit n…', payload: 'visit' },
          { title: 'Price list', payload: 'price' },
        ],
      },
    ])
  })

  it('flattens list rows and keeps the first 13', () => {
    const rows = Array.from({ length: 15 }, (_, i) => ({ id: `r${i}`, title: `Option ${i}` }))
    const [msg] = listToInstagram({ bodyText: 'Pick one', sections: [{ rows: rows.slice(0, 8) }, { rows: rows.slice(8) }] })
    expect(msg.kind === 'text' && msg.quickReplies?.length).toBe(13)
    expect(msg.kind === 'text' && msg.quickReplies?.[12]).toEqual({ title: 'Option 12', payload: 'r12' })
  })

  it('sends media first, then the caption, and saves each as its own row', () => {
    const out = mediaToInstagram('document', 'https://x/brochure.pdf', 'Our brochure')
    expect(out).toEqual([
      { kind: 'file', url: 'https://x/brochure.pdf' },
      { kind: 'text', text: 'Our brochure' },
    ])
    expect(rowForPart(out[0])).toEqual({ content_type: 'document', content_text: null, media_url: 'https://x/brochure.pdf' })
  })
})

describe('instagramTriggers', () => {
  const base = { contactId: 'c', conversationId: 'v', text: 'hi', mid: 'm', replyId: null, firstInbound: false, contactCreated: false }

  it('fires the same triggers as WhatsApp', () => {
    expect(instagramTriggers({ ...base, firstInbound: true, contactCreated: true }, false)).toEqual([
      'new_contact_created',
      'first_inbound_message',
      'new_message_received',
      'keyword_match',
    ])
    expect(instagramTriggers({ ...base, replyId: 'visit' }, false)).toEqual(['new_message_received', 'keyword_match', 'interactive_reply'])
  })

  it('skips message triggers when a flow or a waiting automation took the message', () => {
    expect(instagramTriggers({ ...base, firstInbound: true }, true)).toEqual(['first_inbound_message'])
  })
})
