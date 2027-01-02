import { describe, expect, it } from 'vitest'

import { quoteCurrencyOptions, suggestQuoteCurrency } from './currency'

describe('suggestQuoteCurrency', () => {
  it('uses the customer country from the phone number', () => {
    expect(suggestQuoteCurrency('919836252527', 'USD')).toBe('INR')
    expect(suggestQuoteCurrency('+91 98362 52527', 'USD')).toBe('INR')
    expect(suggestQuoteCurrency('971501234567', 'INR')).toBe('AED')
    expect(suggestQuoteCurrency('447700900123', 'INR')).toBe('GBP')
    expect(suggestQuoteCurrency('14155550123', 'INR')).toBe('USD')
  })
  it('falls back to the workspace currency', () => {
    expect(suggestQuoteCurrency(null, 'USD')).toBe('USD')
    expect(suggestQuoteCurrency('12345', 'EUR')).toBe('EUR')
    expect(suggestQuoteCurrency('33612345678', 'EUR')).toBe('EUR')
    expect(suggestQuoteCurrency('', null)).toBe('INR')
  })
})

describe('quoteCurrencyOptions', () => {
  it('offers INR and USD and keeps an unusual current currency', () => {
    const codes = quoteCurrencyOptions('INR').map((c) => c.code)
    expect(codes).toContain('INR')
    expect(codes).toContain('USD')
    expect(quoteCurrencyOptions('CHF')[0]).toEqual({ code: 'CHF', symbol: 'CHF' })
  })
})
