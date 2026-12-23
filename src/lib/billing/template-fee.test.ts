import { describe, expect, it } from 'vitest'
import { feeUnits, findRate, isPlatformWaba, toBillableCategory, type MetaRate } from './template-fee'
import { formatMessageUnits } from '@/lib/wallets/levels'

const rates: MetaRate[] = [
  { dial_prefix: '91', country: 'India', category: 'marketing', rate_inr: 0.8631 },
  { dial_prefix: '91', country: 'India', category: 'utility', rate_inr: 0.115 },
  { dial_prefix: '1', country: 'USA', category: 'marketing', rate_inr: 2.1 },
  { dial_prefix: '1876', country: 'Jamaica', category: 'marketing', rate_inr: 5.5 },
]

describe('template fee', () => {
  it('maps Meta categories, and refuses service replies', () => {
    expect(toBillableCategory('MARKETING')).toBe('marketing')
    expect(toBillableCategory('marketing_lite')).toBe('marketing')
    expect(toBillableCategory('authentication_international')).toBe('authentication')
    expect(toBillableCategory('service')).toBeNull()
    expect(toBillableCategory(undefined)).toBeNull()
  })

  it('finds the rate by the longest dialling code', () => {
    expect(findRate(rates, '919876543210', 'marketing')?.country).toBe('India')
    expect(findRate(rates, '+1 876 555 0100', 'marketing')?.country).toBe('Jamaica')
    expect(findRate(rates, '14155550100', 'marketing')?.country).toBe('USA')
    expect(findRate(rates, '14155550100', 'utility')).toBeNull()
    expect(findRate(rates, '971501234567', 'marketing')).toBeNull()
  })

  it('charges 10% of the Meta rate exactly, in 1/100 paise', () => {
    // 10% of Rs 0.8631 = Rs 0.08631 → 863 units (Rs 0.0863)
    expect(feeUnits(0.8631, 10)).toBe(863)
    // 10% of Rs 0.115 = Rs 0.0115 → 115 units
    expect(feeUnits(0.115, 10)).toBe(115)
    expect(formatMessageUnits(863)).toBe('₹0.0863')
    expect(formatMessageUnits(5_000_000)).toBe('₹500')
  })

  it('knows Metawox-owned WhatsApp accounts', () => {
    const s = { feePct: 10, enforced: false, platformWabaIds: ['2390219771448926'] }
    expect(isPlatformWaba(s, '2390219771448926')).toBe(true)
    expect(isPlatformWaba(s, '123')).toBe(false)
    expect(isPlatformWaba(s, null)).toBe(false)
  })
})
