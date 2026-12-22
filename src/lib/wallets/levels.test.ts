import { describe, expect, it } from 'vitest'
import { formatCredits, usedPercent, walletLevel } from './levels'

describe('wallet levels', () => {
  it('follows the colour steps since the last recharge', () => {
    expect(walletLevel(1000, 1000)).toBe(0)
    expect(walletLevel(301, 1000)).toBe(0)
    expect(walletLevel(300, 1000)).toBe(70)
    expect(walletLevel(200, 1000)).toBe(80)
    expect(walletLevel(100, 1000)).toBe(90)
    expect(walletLevel(1, 1000)).toBe(90)
    expect(walletLevel(0, 1000)).toBe(100)
  })

  it('treats a never-recharged empty wallet as stopped', () => {
    expect(walletLevel(0, 0)).toBe(100)
    expect(usedPercent(0, 0)).toBe(100)
  })

  it('shows 1 credit per 1,000 tokens, rounded down to one decimal', () => {
    expect(formatCredits(1500)).toBe('1.5')
    expect(formatCredits(1999)).toBe('1.9')
    expect(formatCredits(25000)).toBe('25')
  })
})
