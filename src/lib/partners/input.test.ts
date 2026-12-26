import { describe, expect, it } from 'vitest'
import {
  MAX_TRANSFER,
  monthlyMargin,
  normalizeEmail,
  parseClientUpdate,
  parseNewClient,
  parseTransfer,
  setupLinkUrl,
} from './input'

const known = { industries: ['real_estate', 'education'], plans: ['starter', 'growth', 'pro'] }

describe('parseNewClient', () => {
  it('accepts a full client and tidies spaces and email case', () => {
    const r = parseNewClient(
      { businessName: '  Sharma   Traders ', ownerName: 'Priya Sharma', ownerEmail: ' Priya@Example.COM ', industry: 'education', planId: 'growth' },
      known
    )
    expect(r).toEqual({
      ok: true,
      value: { businessName: 'Sharma Traders', ownerName: 'Priya Sharma', ownerEmail: 'priya@example.com', industry: 'education', planId: 'growth' },
    })
  })

  it('treats industry and plan as optional', () => {
    const r = parseNewClient({ businessName: 'A', ownerName: 'B', ownerEmail: 'b@c.in' }, known)
    expect(r.ok && r.value.industry === null && r.value.planId === null).toBe(true)
  })

  it('names the first bad field', () => {
    expect(parseNewClient({ ownerName: 'B', ownerEmail: 'b@c.in' }, known)).toEqual({ ok: false, error: 'business_name' })
    expect(parseNewClient({ businessName: 'A', ownerEmail: 'b@c.in' }, known)).toEqual({ ok: false, error: 'owner_name' })
    expect(parseNewClient({ businessName: 'A', ownerName: 'B', ownerEmail: 'not-an-email' }, known)).toEqual({ ok: false, error: 'owner_email' })
    expect(parseNewClient({ businessName: 'A', ownerName: 'B', ownerEmail: 'b@c.in', industry: 'mining' }, known)).toEqual({ ok: false, error: 'industry' })
    expect(parseNewClient({ businessName: 'A', ownerName: 'B', ownerEmail: 'b@c.in', planId: 'free' }, known)).toEqual({ ok: false, error: 'plan' })
    expect(parseNewClient('nonsense', known)).toEqual({ ok: false, error: 'business_name' })
  })

  it('caps name length', () => {
    expect(parseNewClient({ businessName: 'x'.repeat(81), ownerName: 'B', ownerEmail: 'b@c.in' }, known).ok).toBe(false)
  })
})

describe('normalizeEmail', () => {
  it('rejects junk', () => {
    expect(normalizeEmail('a@b')).toBeNull()
    expect(normalizeEmail('a b@c.in')).toBeNull()
    expect(normalizeEmail(42)).toBeNull()
    expect(normalizeEmail('A@B.CO')).toBe('a@b.co')
  })
})

describe('parseTransfer', () => {
  it('converts rupees to message units and credits to tokens', () => {
    expect(parseTransfer({ kind: 'message', amount: '₹1,500.50' }, 1000)).toEqual({
      ok: true,
      value: { kind: 'message', units: 15_005_000, amount: 1500.5, note: null },
    })
    expect(parseTransfer({ kind: 'ai', amount: 250, note: ' For Diwali ' }, 1000)).toEqual({
      ok: true,
      value: { kind: 'ai', units: 250_000, amount: 250, note: 'For Diwali' },
    })
  })

  it('refuses zero, negative, fractions of credits, too many decimals and huge amounts', () => {
    expect(parseTransfer({ kind: 'message', amount: '0' }, 1000).ok).toBe(false)
    expect(parseTransfer({ kind: 'message', amount: '-5' }, 1000).ok).toBe(false)
    expect(parseTransfer({ kind: 'message', amount: '1.234' }, 1000).ok).toBe(false)
    expect(parseTransfer({ kind: 'ai', amount: '1.5' }, 1000).ok).toBe(false)
    expect(parseTransfer({ kind: 'message', amount: String(MAX_TRANSFER + 1) }, 1000)).toEqual({ ok: false, error: 'amount_too_large' })
    expect(parseTransfer({ kind: 'gold', amount: '5' }, 1000)).toEqual({ ok: false, error: 'wallet' })
  })
})

describe('parseClientUpdate', () => {
  it('takes only what was sent', () => {
    expect(parseClientUpdate({ planId: 'pro' }, known.plans)).toEqual({ ok: true, value: { planId: 'pro' } })
    expect(parseClientUpdate({ monthlyPriceInr: '2,999', notes: ' Pays on the 5th ' }, known.plans)).toEqual({
      ok: true,
      value: { monthlyPriceInr: 2999, notes: 'Pays on the 5th' },
    })
    expect(parseClientUpdate({ monthlyPriceInr: '', notes: '' }, known.plans)).toEqual({ ok: true, value: { monthlyPriceInr: null, notes: null } })
  })

  it('refuses bad values and empty updates', () => {
    expect(parseClientUpdate({}, known.plans)).toEqual({ ok: false, error: 'nothing_to_change' })
    expect(parseClientUpdate({ planId: 'free' }, known.plans)).toEqual({ ok: false, error: 'plan' })
    expect(parseClientUpdate({ monthlyPriceInr: '12.5' }, known.plans)).toEqual({ ok: false, error: 'price' })
    expect(parseClientUpdate({ notes: 'x'.repeat(501) }, known.plans)).toEqual({ ok: false, error: 'notes' })
  })
})

describe('monthlyMargin', () => {
  it('is the partner price minus the discounted list price', () => {
    expect(monthlyMargin(2999, 1999, 20)).toBe(2999 - 1599)
    expect(monthlyMargin(1000, 1999, 0)).toBe(-999)
    expect(monthlyMargin(null, 1999, 20)).toBeNull()
    expect(monthlyMargin(2999, null, 20)).toBeNull()
  })
})

describe('setupLinkUrl', () => {
  it('points at the auth callback with the token and reset page', () => {
    const u = new URL(setupLinkUrl('https://metawox.com', 'abc123', 'invite'))
    expect(u.origin + u.pathname).toBe('https://metawox.com/auth/callback')
    expect(u.searchParams.get('token_hash')).toBe('abc123')
    expect(u.searchParams.get('type')).toBe('invite')
    expect(u.searchParams.get('next')).toBe('/reset-password')
  })
})
