import { describe, expect, it } from 'vitest'
import {
  addDays,
  customPeriod,
  isDateString,
  periodDays,
  periodFromParams,
  periodParams,
  presetPeriod,
  previousPeriod,
  todayIn,
} from './period'

describe('report periods', () => {
  it('counts presets back from today', () => {
    expect(presetPeriod('today', '2027-01-15')).toEqual({ preset: 'today', from: '2027-01-15', to: '2027-01-15' })
    expect(presetPeriod('7d', '2027-01-15')).toMatchObject({ from: '2027-01-09', to: '2027-01-15' })
    expect(presetPeriod('30d', '2027-01-15')).toMatchObject({ from: '2026-12-17', to: '2027-01-15' })
    expect(presetPeriod('90d', '2027-01-15').from).toBe('2026-10-18')
  })

  it('handles calendar months, including January and leap years', () => {
    expect(presetPeriod('thisMonth', '2027-01-15')).toMatchObject({ from: '2027-01-01', to: '2027-01-15' })
    expect(presetPeriod('lastMonth', '2027-01-15')).toMatchObject({ from: '2026-12-01', to: '2026-12-31' })
    expect(presetPeriod('lastMonth', '2028-03-02')).toMatchObject({ from: '2028-02-01', to: '2028-02-29' })
  })

  it('accepts only sensible custom periods', () => {
    expect(customPeriod('2026-12-01', '2026-12-31', '2027-01-15')).toEqual({ preset: 'custom', from: '2026-12-01', to: '2026-12-31' })
    expect(customPeriod('2026-12-31', '2026-12-01', '2027-01-15')).toBeNull()
    expect(customPeriod('2027-01-01', '2027-01-20', '2027-01-15')).toBeNull()
    expect(customPeriod('2025-01-01', '2026-12-31', '2027-01-15')).toBeNull()
    expect(customPeriod('2026-02-30', '2026-03-01', '2027-01-15')).toBeNull()
    expect(customPeriod(null, '2026-03-01', '2027-01-15')).toBeNull()
  })

  it('reads and writes the URL', () => {
    const today = '2027-01-15'
    expect(periodFromParams(new URLSearchParams('period=7d'), today).from).toBe('2027-01-09')
    expect(periodFromParams(new URLSearchParams('period=custom&from=2026-11-01&to=2026-11-30'), today)).toMatchObject({
      preset: 'custom',
      from: '2026-11-01',
    })
    expect(periodFromParams(new URLSearchParams('from=2026-11-01&to=2026-11-30'), today).preset).toBe('custom')
    expect(periodFromParams(new URLSearchParams('period=custom&from=bad'), today).preset).toBe('30d')
    expect(periodFromParams(new URLSearchParams('period=nope'), today).preset).toBe('30d')
    expect(periodParams({ preset: 'custom', from: '2026-11-01', to: '2026-11-30' })).toEqual({
      period: 'custom',
      from: '2026-11-01',
      to: '2026-11-30',
    })
    expect(periodParams({ preset: '7d', from: 'x', to: 'y' })).toEqual({ period: '7d' })
  })

  it('works out days and the period before', () => {
    expect(periodDays('2027-01-01', '2027-01-01')).toBe(1)
    expect(periodDays('2026-12-01', '2026-12-31')).toBe(31)
    expect(previousPeriod({ from: '2027-01-09', to: '2027-01-15' })).toEqual({ from: '2027-01-02', to: '2027-01-08' })
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28')
    expect(isDateString('2027-02-29')).toBe(false)
  })

  it("gives today's date in a time zone", () => {
    const now = new Date('2027-01-01T20:00:00Z')
    expect(todayIn('Asia/Kolkata', now)).toBe('2027-01-02')
    expect(todayIn('America/New_York', now)).toBe('2027-01-01')
    expect(todayIn('Not/AZone', now)).toBe('2027-01-01')
  })

  it('ignores impossible dates in a link instead of crashing', async () => {
    const { isDateString, periodFromParams } = await import('./period')
    expect(isDateString('2026-13-01')).toBe(false)
    expect(isDateString('2026-02-30')).toBe(false)
    expect(periodFromParams(new URLSearchParams('period=custom&from=2026-13-01&to=2026-12-31'), '2027-01-01').preset).not.toBe('custom')
  })
})
