import { describe, expect, it } from 'vitest'

import { mergeParts } from './load-messages'
import { isAppLocale, resolveLocale } from './locales'

describe('resolveLocale', () => {
  it('prefers the person’s cookie', () => {
    expect(resolveLocale('hi', 'en')).toBe('hi')
  })
  it('falls back to the deployment default, then English', () => {
    expect(resolveLocale(undefined, 'pt')).toBe('pt')
    expect(resolveLocale('xx', 'zz')).toBe('en')
  })
  it('only accepts known locales', () => {
    expect(isAppLocale('hi')).toBe(true)
    expect(isAppLocale('fr')).toBe(false)
    expect(isAppLocale(3)).toBe(false)
  })
})

describe('mergeParts', () => {
  it('deep-merges catalogue parts without sharing objects', () => {
    const a = { A: { x: '1' } }
    const merged = mergeParts([a, { A: { y: '2' } }, { B: { z: '3' } }]) as Record<string, Record<string, string>>
    expect(merged).toEqual({ A: { x: '1', y: '2' }, B: { z: '3' } })
    merged.A.x = 'changed'
    expect(a.A.x).toBe('1')
  })
})
