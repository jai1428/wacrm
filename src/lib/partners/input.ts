// Partner hub (roadmap #37): checks for what a partner sends. Pure, no
// I/O. Each failure is a stable code the UI translates.

import { MESSAGE_UNITS_PER_RUPEE } from '@/lib/wallets/levels'

export type PartnerInputError =
  | 'business_name'
  | 'owner_name'
  | 'owner_email'
  | 'industry'
  | 'plan'
  | 'amount'
  | 'amount_too_large'
  | 'wallet'
  | 'price'
  | 'notes'
  | 'nothing_to_change'

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: PartnerInputError }

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const email = raw.trim().toLowerCase()
  return email.length <= 254 && EMAIL.test(email) ? email : null
}

function text(raw: unknown, max: number): string | null {
  if (typeof raw !== 'string') return null
  const v = raw.replace(/\s+/g, ' ').trim()
  return v.length >= 1 && v.length <= max ? v : null
}

export interface NewClient {
  businessName: string
  ownerName: string
  ownerEmail: string
  industry: string | null
  planId: string | null
}

export function parseNewClient(
  body: unknown,
  known: { industries: readonly string[]; plans: readonly string[] }
): Parsed<NewClient> {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const businessName = text(b.businessName, 80)
  if (!businessName) return { ok: false, error: 'business_name' }
  const ownerName = text(b.ownerName, 80)
  if (!ownerName) return { ok: false, error: 'owner_name' }
  const ownerEmail = normalizeEmail(b.ownerEmail)
  if (!ownerEmail) return { ok: false, error: 'owner_email' }
  let industry: string | null = null
  if (b.industry !== undefined && b.industry !== null && b.industry !== '') {
    if (typeof b.industry !== 'string' || !known.industries.includes(b.industry)) return { ok: false, error: 'industry' }
    industry = b.industry
  }
  let planId: string | null = null
  if (b.planId !== undefined && b.planId !== null && b.planId !== '') {
    if (typeof b.planId !== 'string' || !known.plans.includes(b.planId)) return { ok: false, error: 'plan' }
    planId = b.planId
  }
  return { ok: true, value: { businessName, ownerName, ownerEmail, industry, planId } }
}

/** Largest single transfer: ₹1,00,000 or 1,00,000 AI credits. */
export const MAX_TRANSFER = 100_000

export interface Transfer {
  kind: 'message' | 'ai'
  /** In wallet units: 1/10000 rupee for messages, tokens for AI. */
  units: number
  /** What the person typed: rupees or credits. */
  amount: number
  note: string | null
}

export function parseTransfer(body: unknown, tokensPerCredit: number): Parsed<Transfer> {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  if (b.kind !== 'message' && b.kind !== 'ai') return { ok: false, error: 'wallet' }
  const raw = typeof b.amount === 'number' ? String(b.amount) : typeof b.amount === 'string' ? b.amount : ''
  const cleaned = raw.replace(/[,\s₹]/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return { ok: false, error: 'amount' }
  const amount = Number(cleaned)
  if (!(amount > 0)) return { ok: false, error: 'amount' }
  if (amount > MAX_TRANSFER) return { ok: false, error: 'amount_too_large' }
  if (b.kind === 'ai' && !Number.isInteger(amount)) return { ok: false, error: 'amount' }
  const units = b.kind === 'ai' ? Math.round(amount * tokensPerCredit) : Math.round(amount * MESSAGE_UNITS_PER_RUPEE)
  const note = typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 300) : null
  return { ok: true, value: { kind: b.kind, units, amount, note } }
}

export interface ClientUpdate {
  planId?: string
  monthlyPriceInr?: number | null
  notes?: string | null
}

export function parseClientUpdate(body: unknown, plans: readonly string[]): Parsed<ClientUpdate> {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const out: ClientUpdate = {}
  if ('planId' in b) {
    if (typeof b.planId !== 'string' || !plans.includes(b.planId)) return { ok: false, error: 'plan' }
    out.planId = b.planId
  }
  if ('monthlyPriceInr' in b) {
    const v = b.monthlyPriceInr
    if (v === null || v === '') out.monthlyPriceInr = null
    else {
      const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.replace(/[,\s₹]/g, '') : ''
      if (!/^\d{1,8}$/.test(s)) return { ok: false, error: 'price' }
      out.monthlyPriceInr = Number(s)
    }
  }
  if ('notes' in b) {
    if (b.notes === null || b.notes === '') out.notes = null
    else if (typeof b.notes !== 'string' || b.notes.trim().length > 500) return { ok: false, error: 'notes' }
    else out.notes = b.notes.trim()
  }
  if (Object.keys(out).length === 0) return { ok: false, error: 'nothing_to_change' }
  return { ok: true, value: out }
}

/**
 * What the partner earns from one client a month: their price minus
 * the Metawox list price after the partner discount. null when either
 * side is unknown.
 */
export function monthlyMargin(
  partnerPriceInr: number | null,
  listPriceInr: number | null,
  discountPct: number
): number | null {
  if (partnerPriceInr == null || listPriceInr == null) return null
  const cost = Math.round(listPriceInr * (1 - Math.min(Math.max(discountPct, 0), 90) / 100))
  return partnerPriceInr - cost
}

/**
 * The set-password link a partner shares with a new client's owner.
 * Goes through /auth/callback, which verifies the token and opens the
 * reset-password page.
 */
export function setupLinkUrl(baseUrl: string, tokenHash: string, type: 'invite' | 'recovery'): string {
  const u = new URL('/auth/callback', baseUrl)
  u.searchParams.set('token_hash', tokenHash)
  u.searchParams.set('type', type)
  u.searchParams.set('next', '/reset-password')
  return u.toString()
}
