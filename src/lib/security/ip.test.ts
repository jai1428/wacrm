import { describe, expect, it } from 'vitest'
import { clientIpFromHeaders, ipAllowed, normalizeRules, parseIp, parseRule } from './ip'

describe('parseIp', () => {
  it('reads IPv4 and IPv6', () => {
    expect(parseIp('203.0.113.7')).toEqual({ v: 4, bytes: [203, 0, 113, 7] })
    expect(parseIp('2001:db8::1')?.v).toBe(6)
    expect(parseIp('::1')?.bytes.at(-1)).toBe(1)
    expect(parseIp('[2001:db8::1]')?.v).toBe(6)
  })
  it('treats IPv4-mapped IPv6 as IPv4', () => {
    expect(parseIp('::ffff:203.0.113.7')).toEqual({ v: 4, bytes: [203, 0, 113, 7] })
  })
  it('rejects junk', () => {
    for (const s of ['', '256.1.1.1', '1.2.3', 'abc', '1::2::3', '12345::', '1.2.3.4.5', 'g::1']) {
      expect(parseIp(s), s).toBeNull()
    }
  })
})

describe('parseRule', () => {
  it('reads single addresses and ranges', () => {
    expect(parseRule('10.0.0.0/8')?.prefix).toBe(8)
    expect(parseRule('10.1.2.3')?.prefix).toBe(32)
    expect(parseRule('2001:db8::/32')?.prefix).toBe(32)
  })
  it('rejects bad lengths', () => {
    expect(parseRule('10.0.0.0/33')).toBeNull()
    expect(parseRule('10.0.0.0/x')).toBeNull()
    expect(parseRule('10.0.0.0/8/1')).toBeNull()
  })
})

describe('ipAllowed', () => {
  const rules = ['203.0.113.0/24', '198.51.100.9', '2001:db8:abcd::/48']
  it('matches addresses inside a rule', () => {
    expect(ipAllowed('203.0.113.200', rules)).toBe(true)
    expect(ipAllowed('198.51.100.9', rules)).toBe(true)
    expect(ipAllowed('2001:db8:abcd:12::5', rules)).toBe(true)
    expect(ipAllowed('::ffff:203.0.113.1', rules)).toBe(true)
  })
  it('refuses addresses outside every rule', () => {
    expect(ipAllowed('203.0.114.1', rules)).toBe(false)
    expect(ipAllowed('198.51.100.10', rules)).toBe(false)
    expect(ipAllowed('2001:db8:abce::1', rules)).toBe(false)
    expect(ipAllowed(null, rules)).toBe(false)
    expect(ipAllowed('nonsense', rules)).toBe(false)
  })
  it('handles prefixes that are not byte-aligned', () => {
    expect(ipAllowed('10.0.0.127', ['10.0.0.0/25'])).toBe(true)
    expect(ipAllowed('10.0.0.128', ['10.0.0.0/25'])).toBe(false)
    expect(ipAllowed('1.2.3.4', ['0.0.0.0/0'])).toBe(true)
  })
})

describe('normalizeRules', () => {
  it('splits, trims, drops comments and duplicates, and reports bad entries', () => {
    const out = normalizeRules('203.0.113.7 # office\n203.0.113.7, 10.0.0.0/8\nhello\n\n2001:DB8::/32')
    expect(out.rules).toEqual(['203.0.113.7', '10.0.0.0/8', '2001:db8::/32'])
    expect(out.invalid).toEqual(['hello'])
  })
})

describe('clientIpFromHeaders', () => {
  const h = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null })
  it('prefers x-real-ip, then the first x-forwarded-for entry', () => {
    expect(clientIpFromHeaders(h({ 'x-real-ip': '1.1.1.1', 'x-forwarded-for': '2.2.2.2' }))).toBe('1.1.1.1')
    expect(clientIpFromHeaders(h({ 'x-forwarded-for': '2.2.2.2, 3.3.3.3' }))).toBe('2.2.2.2')
    expect(clientIpFromHeaders(h({}))).toBeNull()
  })
})
