import { describe, expect, it } from 'vitest'
import { isPreviewBot, isValidWaPhone, phoneDigits, slugify, SLUG_PATTERN, suggestSlug, waMeUrl, widgetSnippet } from './wa-links'

describe('wa links', () => {
  it('cleans phone numbers', () => {
    expect(phoneDigits('+91 98300-12345')).toBe('919830012345')
    expect(phoneDigits('0091 98300 12345')).toBe('919830012345')
    expect(isValidWaPhone('919830012345')).toBe(true)
    expect(isValidWaPhone('12345')).toBe(false)
  })

  it('builds wa.me links', () => {
    expect(waMeUrl('+1 555-867-2938')).toBe('https://wa.me/15558672938')
    expect(waMeUrl('919830012345', 'Hi, I saw your Diwali offer & want price')).toBe(
      'https://wa.me/919830012345?text=Hi%2C%20I%20saw%20your%20Diwali%20offer%20%26%20want%20price',
    )
  })

  it('makes valid slugs', () => {
    expect(slugify('Diwali Poster 2026!')).toBe('diwali-poster-2026')
    expect(slugify('Café Menü')).toBe('cafe-menu')
    for (const label of ['Diwali Poster', 'x', '!!', 'A very long label that keeps going and going forever']) {
      expect(SLUG_PATTERN.test(suggestSlug(label))).toBe(true)
    }
  })

  it('spots link-preview bots', () => {
    expect(isPreviewBot('WhatsApp/2.23.20.0 A')).toBe(true)
    expect(isPreviewBot('facebookexternalhit/1.1')).toBe(true)
    expect(isPreviewBot('')).toBe(true)
    expect(isPreviewBot('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1')).toBe(false)
  })

  it('writes safe widget code', () => {
    const code = widgetSnippet('https://metawox.com', {
      phone: '+91 98300 12345',
      message: 'Hi "there" <b>',
      greeting: 'Need help?',
      buttonText: '',
      color: '#25D366',
      position: 'left',
      delay: 5,
    })
    expect(code).toBe(
      '<script src="https://metawox.com/widget.js" data-phone="919830012345" data-message="Hi &quot;there&quot; &lt;b&gt;" data-greeting="Need help?" data-color="#25D366" data-position="left" data-delay="5" async></script>',
    )
  })
})
