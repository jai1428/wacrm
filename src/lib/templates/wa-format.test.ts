import { describe, expect, it } from 'vitest'
import { fillVariables, parseWaLine } from './wa-format'

describe('WhatsApp formatting', () => {
  it('fills samples and leaves blanks as placeholders', () => {
    expect(fillVariables('Hi {{1}}, order {{2}}', ['Priya', ''])).toBe('Hi Priya, order {{2}}')
  })

  it('parses bold, italic, strike, mono and placeholders', () => {
    expect(parseWaLine('Get *20% off* today, _hurry_ ~₹999~ ```CODE``` {{3}}')).toEqual([
      { text: 'Get ' },
      { text: '20% off', bold: true },
      { text: ' today, ' },
      { text: 'hurry', italic: true },
      { text: ' ' },
      { text: '₹999', strike: true },
      { text: ' ' },
      { text: 'CODE', mono: true },
      { text: ' ' },
      { text: '{{3}}', variable: true },
    ])
  })

  it('nests one style inside another', () => {
    expect(parseWaLine('*_big sale_*')).toEqual([{ text: 'big sale', bold: true, italic: true }])
  })

  it('leaves lone symbols alone', () => {
    expect(parseWaLine('2 * 3 = 6')).toEqual([{ text: '2 * 3 = 6' }])
  })
})
