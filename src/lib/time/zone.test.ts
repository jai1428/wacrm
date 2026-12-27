import { describe, expect, it } from 'vitest'
import { cleanTimeZone, resolveTimeZone } from './zone'

describe('time zone cookie', () => {
  it('accepts real zones and falls back to India time', () => {
    expect(cleanTimeZone('Europe/London')).toBe('Europe/London')
    expect(cleanTimeZone('Not/AZone')).toBeNull()
    expect(cleanTimeZone('<script>')).toBeNull()
    expect(resolveTimeZone(undefined)).toBe('Asia/Kolkata')
    expect(resolveTimeZone('America/New_York')).toBe('America/New_York')
  })
})
