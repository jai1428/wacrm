import { describe, expect, it } from 'vitest'

import { pickSavedParams, savedSearch } from './saved'

describe('saved report views', () => {
  it('keeps only known, valid settings', () => {
    const p = pickSavedParams(new URLSearchParams('tab=compare&period=custom&from=2026-10-01&to=2026-12-31&vs=custom&vsFrom=2025-10-01&vsTo=2025-12-31&months=12&evil=1'))
    expect(p).toEqual({ tab: 'compare', period: 'custom', from: '2026-10-01', to: '2026-12-31', vs: 'custom', vsFrom: '2025-10-01', vsTo: '2025-12-31', months: 12 })
  })

  it('drops bad values', () => {
    expect(pickSavedParams(new URLSearchParams('tab=admin&period=custom&from=2026-13-01&to=x&vs=nope&months=7'))).toEqual({})
    expect(pickSavedParams(new URLSearchParams('period=custom&from=2026-12-31&to=2026-12-01'))).toEqual({})
    expect(pickSavedParams({ period: '90d', months: '6' })).toEqual({ period: '90d', months: 6 })
  })

  it('turns a saved view back into the page address', () => {
    expect(savedSearch({ tab: 'business', period: '30d' })).toBe('period=30d')
    expect(savedSearch({ tab: 'stages', period: 'lastMonth', months: 3 })).toBe('tab=stages&period=lastMonth&months=3')
    expect(savedSearch(null)).toBe('')
  })
})
