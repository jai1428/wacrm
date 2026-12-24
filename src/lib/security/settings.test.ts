import { describe, expect, it } from 'vitest'
import { DEFAULT_SECURITY, parseSecurityPatch, touchesOwnerFields } from './settings'

describe('parseSecurityPatch', () => {
  it('accepts a normal change', () => {
    const r = parseSecurityPatch({ require_two_step: true, message_retention_days: 365, media_retention_days: 'off' }, DEFAULT_SECURITY)
    expect(r).toEqual({ ok: true, patch: { require_two_step: true, message_retention_days: 365, media_retention_days: null } })
  })
  it('cleans the IP list and reports bad entries', () => {
    expect(parseSecurityPatch({ ip_rules: '1.2.3.4\n10.0.0.0/8, 1.2.3.4' }, DEFAULT_SECURITY)).toEqual({
      ok: true,
      patch: { ip_rules: ['1.2.3.4', '10.0.0.0/8'] },
    })
    expect(parseSecurityPatch({ ip_rules: 'office wifi' }, DEFAULT_SECURITY)).toEqual({
      ok: false,
      error: { code: 'invalid_ips', invalid: ['office wifi'] },
    })
  })
  it('refuses turning the IP list on while it is empty', () => {
    expect(parseSecurityPatch({ ip_rules_enabled: true }, DEFAULT_SECURITY)).toEqual({ ok: false, error: { code: 'ips_needed' } })
    expect(parseSecurityPatch({ ip_rules_enabled: true, ip_rules: ['1.1.1.1'] }, DEFAULT_SECURITY).ok).toBe(true)
    expect(parseSecurityPatch({ ip_rules: [] }, { ...DEFAULT_SECURITY, ip_rules_enabled: true, ip_rules: ['1.1.1.1'] })).toEqual({
      ok: false,
      error: { code: 'ips_needed' },
    })
  })
  it('only allows the offered retention periods', () => {
    expect(parseSecurityPatch({ message_retention_days: 10 }, DEFAULT_SECURITY)).toEqual({ ok: false, error: { code: 'bad_retention' } })
    expect(parseSecurityPatch({ media_retention_days: 730 }, DEFAULT_SECURITY)).toEqual({ ok: false, error: { code: 'bad_retention' } })
  })
  it('refuses wrong types', () => {
    expect(parseSecurityPatch({ require_two_step: 'yes' }, DEFAULT_SECURITY).ok).toBe(false)
    expect(parseSecurityPatch(null, DEFAULT_SECURITY).ok).toBe(false)
    expect(parseSecurityPatch({ ip_rules: 5 }, DEFAULT_SECURITY).ok).toBe(false)
  })
})

describe('touchesOwnerFields', () => {
  it('flags IP settings only', () => {
    expect(touchesOwnerFields({ ip_rules: [] })).toBe(true)
    expect(touchesOwnerFields({ require_two_step: true })).toBe(false)
  })
})
