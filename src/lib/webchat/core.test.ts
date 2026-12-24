import { describe, expect, it } from 'vitest'

import { HANDOFF_SENTINEL } from '@/lib/ai/defaults'

import { cleanText, corsHeaders, embedSnippet, normalizeDomain, originAllowed, publicConfig, toAiMessages, transcriptNote, visitorPhone, webChatPrompt, whatsappLink, type WebChatLine } from './core'

const at = '2026-12-24T05:00:00Z'

describe('web chat helpers', () => {
  it('cleans visitor text', () => {
    expect(cleanText('  hi\u0007 there \n\n\n\nok ')).toBe('hi there \n\nok')
    expect(cleanText('   ')).toBeNull()
    expect(cleanText(42)).toBeNull()
    expect(cleanText('x'.repeat(2000))!.length).toBe(1000)
  })

  it('normalizes domains', () => {
    expect(normalizeDomain('https://www.Shop.Example.com/path')).toBe('shop.example.com')
    expect(normalizeDomain('example.com:8080')).toBe('example.com')
    expect(normalizeDomain('not a domain')).toBeNull()
  })

  it('checks allowed sites, including subdomains', () => {
    expect(originAllowed(null, [])).toBe(true)
    expect(originAllowed('https://shop.example.com', ['example.com'])).toBe(true)
    expect(originAllowed('https://www.example.com', ['example.com'])).toBe(true)
    expect(originAllowed('https://badexample.com', ['example.com'])).toBe(false)
    expect(originAllowed(null, ['example.com'])).toBe(false)
    expect(corsHeaders('https://a.com')['Access-Control-Allow-Origin']).toBe('https://a.com')
  })

  it('reads visitor phone numbers', () => {
    expect(visitorPhone('98765 43210')).toBe('919876543210')
    expect(visitorPhone('09876543210')).toBe('919876543210')
    expect(visitorPhone('+1 415 555 0100')).toBe('14155550100')
    expect(visitorPhone('12345')).toBeNull()
    expect(visitorPhone(undefined)).toBeNull()
  })

  it('turns the chat into alternating AI turns starting with the visitor', () => {
    const lines: WebChatLine[] = [
      { role: 'ai', text: 'Hi!', at },
      { role: 'visitor', text: 'Price?', at },
      { role: 'visitor', text: 'For 2 people', at },
      { role: 'system', text: 'note', at },
      { role: 'ai', text: '₹999', at },
    ]
    expect(toAiMessages(lines)).toEqual([
      { role: 'user', content: 'Price?\nFor 2 people' },
      { role: 'assistant', content: '₹999' },
    ])
  })

  it('builds a prompt with handover and knowledge', () => {
    const p = webChatPrompt({ businessPrompt: 'We sell tours.', knowledge: ['Goa tour ₹999'], canHandOver: true })
    expect(p).toContain(HANDOFF_SENTINEL)
    expect(p).toContain('We sell tours.')
    expect(p).toContain('[1] Goa tour ₹999')
  })

  it('writes a transcript note and links', () => {
    const note = transcriptNote(
      [
        { role: 'ai', text: 'Hi!', at },
        { role: 'visitor', text: 'Price?\nNow', at },
      ],
      'https://example.com/tours',
    )
    expect(note.split('\n')[0]).toBe('Website chat on https://example.com/tours (1 visitor messages)')
    expect(note).toContain('10:30 Visitor: Price? Now')
    expect(whatsappLink('919800000000', 'Asha')).toBe(`https://wa.me/919800000000?text=${encodeURIComponent("Hi, I'm Asha. I was chatting on your website.")}`)
    expect(embedSnippet('https://metawox.com', 'abc')).toBe('<script src="https://metawox.com/chat.js" data-id="abc" async></script>')
  })

  it('never exposes internal ids in the public config', () => {
    const cfg = publicConfig({
      account_id: 'secret-account',
      public_id: 'p',
      enabled: true,
      use_ai: true,
      title: 'T',
      greeting: 'G',
      color: '#000000',
      position: 'right',
      whatsapp_phone: '919800000000',
      ask_details: 'handover',
      allowed_domains: [],
      max_ai_replies: 5,
    })
    expect(JSON.stringify(cfg)).not.toContain('secret-account')
    expect(JSON.stringify(cfg)).not.toContain('919800000000')
    expect(cfg.whatsapp).toBe(true)
  })
})
