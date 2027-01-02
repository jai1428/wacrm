/**
 * Quotations (roadmap #82). Pure functions, no I/O: lines and totals
 * (discounts, GST / tax, shipping), checking what a teammate types, the
 * WhatsApp message that goes with a quotation, and reading rows.
 *
 * Money is worked in paise/cents (integers) so totals never drift.
 */

import type { Product } from '@/lib/catalog/products'

export const QUOTE_STATUSES = ['draft', 'sent', 'accepted', 'declined', 'expired', 'replaced'] as const
export type QuoteStatus = (typeof QUOTE_STATUSES)[number]

/** single: one tax line per rate ("GST 18%"); cgst_sgst: split in halves (same state in India); igst: one IGST line; none: no tax. */
export const TAX_MODES = ['single', 'cgst_sgst', 'igst', 'none'] as const
export type TaxMode = (typeof TAX_MODES)[number]

export interface QuoteLine {
  productId: string | null
  name: string
  description: string | null
  qty: number
  unit: string | null
  unitPrice: number
  discountPct: number
  taxRate: number
  taxCode: string | null
}

export interface LineAmounts {
  gross: number
  discount: number
  net: number
  tax: number
  total: number
}

export interface TaxRow {
  /** e.g. "GST 18%", "CGST 9%". The label word comes from the caller. */
  kind: 'tax' | 'cgst' | 'sgst' | 'igst'
  rate: number
  base: number
  amount: number
}

export interface Totals {
  lines: LineAmounts[]
  subtotal: number
  lineDiscounts: number
  extraDiscount: number
  discountTotal: number
  taxable: number
  taxes: TaxRow[]
  taxTotal: number
  shipping: number
  total: number
}

export const LIMITS = {
  lines: 100,
  lineName: 200,
  lineDescription: 500,
  title: 200,
  notes: 2000,
  terms: 4000,
  maxQty: 10_000_000,
  maxPrice: 1_000_000_000,
} as const

const cents = (v: number) => Math.round(v * 100)
const money = (c: number) => Math.round(c) / 100

/**
 * Works out every amount. An extra discount (an amount off the whole
 * quotation) is shared across lines by their value before tax, so each
 * line's tax is worked on what the customer really pays.
 */
export function computeTotals(lines: readonly QuoteLine[], opts: { extraDiscount?: number; shipping?: number; taxMode?: TaxMode } = {}): Totals {
  const mode = opts.taxMode ?? 'single'
  const rows = lines.map((l) => {
    const gross = cents(l.qty * l.unitPrice)
    const discount = Math.round((gross * Math.min(Math.max(l.discountPct, 0), 100)) / 100)
    return { gross, discount, afterLine: gross - discount, rate: mode === 'none' ? 0 : Math.max(0, l.taxRate) }
  })
  const afterLines = rows.reduce((s, r) => s + r.afterLine, 0)
  const extra = Math.min(cents(opts.extraDiscount ?? 0), afterLines)
  // Share the extra discount by value; the last line takes the rounding left over.
  let left = extra
  const shares = rows.map((r, i) => {
    if (i === rows.length - 1) return left
    const share = afterLines > 0 ? Math.round((extra * r.afterLine) / afterLines) : 0
    left -= share
    return share
  })
  const lineAmounts: LineAmounts[] = []
  const byRate = new Map<number, { base: number; amount: number }>()
  rows.forEach((r, i) => {
    const net = r.afterLine - (shares[i] ?? 0)
    const tax = Math.round((net * r.rate) / 100)
    lineAmounts.push({ gross: money(r.gross), discount: money(r.discount), net: money(net), tax: money(tax), total: money(net + tax) })
    if (r.rate > 0) {
      const t = byRate.get(r.rate) ?? { base: 0, amount: 0 }
      t.base += net
      t.amount += tax
      byRate.set(r.rate, t)
    }
  })
  const taxes: TaxRow[] = []
  for (const [rate, t] of [...byRate.entries()].sort((a, b) => a[0] - b[0])) {
    if (mode === 'cgst_sgst') {
      const half = Math.floor(t.amount / 2)
      taxes.push({ kind: 'cgst', rate: rate / 2, base: money(t.base), amount: money(t.amount - half) })
      taxes.push({ kind: 'sgst', rate: rate / 2, base: money(t.base), amount: money(half) })
    } else taxes.push({ kind: mode === 'igst' ? 'igst' : 'tax', rate, base: money(t.base), amount: money(t.amount) })
  }
  const subtotal = rows.reduce((s, r) => s + r.gross, 0)
  const lineDiscounts = rows.reduce((s, r) => s + r.discount, 0)
  const taxTotal = [...byRate.values()].reduce((s, t) => s + t.amount, 0)
  const shipping = Math.max(0, cents(opts.shipping ?? 0))
  const taxable = afterLines - extra
  return {
    lines: lineAmounts,
    subtotal: money(subtotal),
    lineDiscounts: money(lineDiscounts),
    extraDiscount: money(extra),
    discountTotal: money(lineDiscounts + extra),
    taxable: money(taxable),
    taxes,
    taxTotal: money(taxTotal),
    shipping: money(shipping),
    total: money(taxable + taxTotal + shipping),
  }
}

/** A line filled in from a catalog product (price on request starts at 0). */
export function lineFromProduct(p: Pick<Product, 'id' | 'name' | 'description' | 'unit' | 'price' | 'minOrder' | 'taxRate' | 'taxCode' | 'priceType'>): QuoteLine {
  return {
    productId: p.id,
    name: p.name,
    description: p.description ? p.description.slice(0, 200) : null,
    qty: p.minOrder && p.minOrder > 0 ? p.minOrder : 1,
    unit: p.unit,
    unitPrice: p.priceType === 'on_request' ? 0 : (p.price ?? 0),
    discountPct: 0,
    taxRate: p.taxRate ?? 0,
    taxCode: p.taxCode,
  }
}

export const emptyLine = (): QuoteLine => ({ productId: null, name: '', description: null, qty: 1, unit: null, unitPrice: 0, discountPct: 0, taxRate: 0, taxCode: null })

// ------------------------------------------------------------
// Checking input
// ------------------------------------------------------------

export type QuoteError = 'contactRequired' | 'noLines' | 'lineName' | 'lineQty' | 'linePrice' | 'lineDiscount' | 'lineTax' | 'tooLong' | 'dateInvalid' | 'amountInvalid' | 'currencyInvalid'

export interface QuoteDraft {
  contactId: string
  dealId: string | null
  title: string | null
  currency: string
  taxMode: TaxMode
  items: QuoteLine[]
  extraDiscount: number
  shipping: number
  validUntil: string | null
  notes: string | null
  terms: string | null
}

const num = (v: unknown): number | null => {
  if (v === '' || v == null) return null
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[,\s%]/g, ''))
  return Number.isFinite(n) ? n : null
}
const str = (v: unknown, max: number): { value: string | null; tooLong: boolean } => {
  if (v == null) return { value: null, tooLong: false }
  const s = String(v).trim()
  return { value: s || null, tooLong: s.length > max }
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE = /^\d{4}-\d{2}-\d{2}$/

export type QuoteCheck = { ok: true; draft: QuoteDraft } | { ok: false; errors: { field: string; error: QuoteError }[] }

/** Checks a quotation a teammate is saving. Lines with no name and no price are dropped. */
export function checkQuote(input: Record<string, unknown>, defaults: { currency: string; taxMode: TaxMode }): QuoteCheck {
  const errors: { field: string; error: QuoteError }[] = []
  const contactId = typeof input.contactId === 'string' && UUID.test(input.contactId) ? input.contactId : ''
  if (!contactId) errors.push({ field: 'contactId', error: 'contactRequired' })
  const dealId = typeof input.dealId === 'string' && UUID.test(input.dealId) ? input.dealId : null
  const title = str(input.title, LIMITS.title)
  if (title.tooLong) errors.push({ field: 'title', error: 'tooLong' })
  const currency = typeof input.currency === 'string' && /^[A-Z]{3}$/.test(input.currency.trim().toUpperCase()) ? input.currency.trim().toUpperCase() : input.currency ? '' : defaults.currency
  if (!currency) errors.push({ field: 'currency', error: 'currencyInvalid' })
  const taxMode = (TAX_MODES as readonly string[]).includes(String(input.taxMode)) ? (input.taxMode as TaxMode) : defaults.taxMode

  const items: QuoteLine[] = []
  const rawItems = Array.isArray(input.items) ? input.items : []
  rawItems.slice(0, LIMITS.lines + 1).forEach((raw, i) => {
    if (!raw || typeof raw !== 'object') return
    const r = raw as Record<string, unknown>
    const name = str(r.name, LIMITS.lineName)
    const price = num(r.unitPrice)
    if (!name.value && (price == null || price === 0)) return
    const field = (k: string) => `items.${i}.${k}`
    if (!name.value) errors.push({ field: field('name'), error: 'lineName' })
    if (name.tooLong) errors.push({ field: field('name'), error: 'tooLong' })
    const qty = num(r.qty)
    if (qty == null || qty <= 0 || qty > LIMITS.maxQty) errors.push({ field: field('qty'), error: 'lineQty' })
    if (price == null || price < 0 || price > LIMITS.maxPrice) errors.push({ field: field('unitPrice'), error: 'linePrice' })
    const discountPct = num(r.discountPct) ?? 0
    if (discountPct < 0 || discountPct > 100) errors.push({ field: field('discountPct'), error: 'lineDiscount' })
    const taxRate = num(r.taxRate) ?? 0
    if (taxRate < 0 || taxRate > 100) errors.push({ field: field('taxRate'), error: 'lineTax' })
    const description = str(r.description, LIMITS.lineDescription)
    if (description.tooLong) errors.push({ field: field('description'), error: 'tooLong' })
    items.push({
      productId: typeof r.productId === 'string' && UUID.test(r.productId) ? r.productId : null,
      name: name.value ?? '',
      description: description.value,
      qty: qty ?? 0,
      unit: str(r.unit, 30).value?.slice(0, 30) ?? null,
      unitPrice: price == null ? 0 : Math.round(price * 100) / 100,
      discountPct: Math.round(discountPct * 100) / 100,
      taxRate: Math.round(taxRate * 100) / 100,
      taxCode: str(r.taxCode, 20).value?.slice(0, 20) ?? null,
    })
  })
  if (items.length > LIMITS.lines) errors.push({ field: 'items', error: 'tooLong' })
  if (!items.length) errors.push({ field: 'items', error: 'noLines' })

  const extraDiscount = num(input.extraDiscount) ?? 0
  const shipping = num(input.shipping) ?? 0
  if (extraDiscount < 0 || extraDiscount > LIMITS.maxPrice) errors.push({ field: 'extraDiscount', error: 'amountInvalid' })
  if (shipping < 0 || shipping > LIMITS.maxPrice) errors.push({ field: 'shipping', error: 'amountInvalid' })
  const validUntil = input.validUntil ? String(input.validUntil) : null
  if (validUntil && (!DATE.test(validUntil) || Number.isNaN(Date.parse(`${validUntil}T00:00:00Z`)))) errors.push({ field: 'validUntil', error: 'dateInvalid' })
  const notes = str(input.notes, LIMITS.notes)
  if (notes.tooLong) errors.push({ field: 'notes', error: 'tooLong' })
  const terms = str(input.terms, LIMITS.terms)
  if (terms.tooLong) errors.push({ field: 'terms', error: 'tooLong' })

  if (errors.length) return { ok: false, errors }
  return {
    ok: true,
    draft: {
      contactId,
      dealId,
      title: title.value,
      currency,
      taxMode,
      items: items.slice(0, LIMITS.lines),
      extraDiscount: Math.round(extraDiscount * 100) / 100,
      shipping: Math.round(shipping * 100) / 100,
      validUntil,
      notes: notes.value,
      terms: terms.value,
    },
  }
}

/** The database row for a checked draft, with its totals. */
export function draftRow(d: QuoteDraft) {
  const t = computeTotals(d.items, { extraDiscount: d.extraDiscount, shipping: d.shipping, taxMode: d.taxMode })
  return {
    contact_id: d.contactId,
    deal_id: d.dealId,
    title: d.title,
    currency: d.currency,
    tax_mode: d.taxMode,
    items: d.items,
    extra_discount: t.extraDiscount,
    shipping: t.shipping,
    subtotal: t.subtotal,
    discount_total: t.discountTotal,
    tax_total: t.taxTotal,
    total: t.total,
    valid_until: d.validUntil,
    notes: d.notes,
    terms: d.terms,
  }
}

// ------------------------------------------------------------
// Reading rows
// ------------------------------------------------------------

export interface QuoteSnapshot {
  business: { name: string | null; address: string | null; taxId: string | null; phone: string | null; email: string | null; logoUrl: string | null }
  customer: { name: string | null; phone: string | null; email: string | null; company: string | null }
}

export interface Quote {
  id: string
  number: string | null
  version: number
  parentId: string | null
  contactId: string
  dealId: string | null
  title: string | null
  status: QuoteStatus
  currency: string
  taxMode: TaxMode
  items: QuoteLine[]
  extraDiscount: number
  shipping: number
  total: number
  validUntil: string | null
  notes: string | null
  terms: string | null
  snapshot: QuoteSnapshot | null
  publicToken: string | null
  sentAt: string | null
  viewedAt: string | null
  acceptedAt: string | null
  declinedAt: string | null
  responseName: string | null
  responseNote: string | null
  createdBy: string | null
  createdAt: string
  updatedAt: string
  contact?: { name: string | null; phone: string | null } | null
}

export const QUOTE_COLUMNS =
  'id, number, version, parent_id, contact_id, deal_id, title, status, currency, tax_mode, items, extra_discount, shipping, total, valid_until, notes, terms, snapshot, public_token, sent_at, viewed_at, accepted_at, declined_at, response_name, response_note, created_by, created_at, updated_at'

const n0 = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)
const s0 = (v: unknown) => (typeof v === 'string' && v ? v : null)

export function parseLine(raw: unknown): QuoteLine | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.name !== 'string') return null
  return {
    productId: s0(r.productId),
    name: r.name,
    description: s0(r.description),
    qty: n0(r.qty),
    unit: s0(r.unit),
    unitPrice: n0(r.unitPrice),
    discountPct: n0(r.discountPct),
    taxRate: n0(r.taxRate),
    taxCode: s0(r.taxCode),
  }
}

export function parseQuote(raw: unknown): Quote | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.id !== 'string' || typeof r.contact_id !== 'string') return null
  const contact = r.contact && typeof r.contact === 'object' ? (r.contact as Record<string, unknown>) : null
  return {
    id: r.id,
    number: s0(r.number),
    version: n0(r.version) || 1,
    parentId: s0(r.parent_id),
    contactId: r.contact_id,
    dealId: s0(r.deal_id),
    title: s0(r.title),
    status: (QUOTE_STATUSES as readonly string[]).includes(String(r.status)) ? (r.status as QuoteStatus) : 'draft',
    currency: typeof r.currency === 'string' ? r.currency : 'INR',
    taxMode: (TAX_MODES as readonly string[]).includes(String(r.tax_mode)) ? (r.tax_mode as TaxMode) : 'single',
    items: (Array.isArray(r.items) ? r.items : []).map(parseLine).filter((l): l is QuoteLine => !!l),
    extraDiscount: n0(r.extra_discount),
    shipping: n0(r.shipping),
    total: n0(r.total),
    validUntil: s0(r.valid_until),
    notes: s0(r.notes),
    terms: s0(r.terms),
    snapshot: r.snapshot && typeof r.snapshot === 'object' ? (r.snapshot as QuoteSnapshot) : null,
    publicToken: s0(r.public_token),
    sentAt: s0(r.sent_at),
    viewedAt: s0(r.viewed_at),
    acceptedAt: s0(r.accepted_at),
    declinedAt: s0(r.declined_at),
    responseName: s0(r.response_name),
    responseNote: s0(r.response_note),
    createdBy: s0(r.created_by),
    createdAt: String(r.created_at ?? ''),
    updatedAt: String(r.updated_at ?? ''),
    contact: contact ? { name: s0(contact.name), phone: s0(contact.phone) } : null,
  }
}

/** "Q-2027-0004" or "Q-2027-0004 v2". */
export function quoteLabel(q: Pick<Quote, 'number' | 'version'>, draftWord: string): string {
  if (!q.number) return draftWord
  return q.version > 1 ? `${q.number} v${q.version}` : q.number
}

export interface QuoteSettings {
  prefix: string
  validityDays: number
  reminderDays: number
  taxMode: TaxMode
  terms: string | null
  notes: string | null
  businessName: string | null
  businessAddress: string | null
  businessTaxId: string | null
  businessPhone: string | null
  businessEmail: string | null
  logoUrl: string | null
}

export const DEFAULT_SETTINGS: QuoteSettings = {
  prefix: 'Q',
  validityDays: 15,
  reminderDays: 3,
  taxMode: 'single',
  terms: null,
  notes: null,
  businessName: null,
  businessAddress: null,
  businessTaxId: null,
  businessPhone: null,
  businessEmail: null,
  logoUrl: null,
}

export function parseSettings(raw: unknown): QuoteSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SETTINGS }
  const r = raw as Record<string, unknown>
  return {
    prefix: typeof r.prefix === 'string' && r.prefix ? r.prefix : 'Q',
    validityDays: n0(r.validity_days) || 15,
    reminderDays: r.reminder_days == null ? 3 : n0(r.reminder_days),
    taxMode: (TAX_MODES as readonly string[]).includes(String(r.tax_mode)) ? (r.tax_mode as TaxMode) : 'single',
    terms: s0(r.terms),
    notes: s0(r.notes),
    businessName: s0(r.business_name),
    businessAddress: s0(r.business_address),
    businessTaxId: s0(r.business_tax_id),
    businessPhone: s0(r.business_phone),
    businessEmail: s0(r.business_email),
    logoUrl: s0(r.logo_url),
  }
}

/** Checks quotation settings from the form; returns the row or the first problem. */
export function checkSettings(input: Record<string, unknown>): { ok: true; row: Record<string, unknown> } | { ok: false; field: string } {
  const prefix = String(input.prefix ?? 'Q').trim()
  if (!/^[A-Za-z0-9/-]{1,10}$/.test(prefix)) return { ok: false, field: 'prefix' }
  const validity = num(input.validityDays)
  if (validity == null || !Number.isInteger(validity) || validity < 1 || validity > 365) return { ok: false, field: 'validityDays' }
  const reminder = num(input.reminderDays)
  if (reminder == null || !Number.isInteger(reminder) || reminder < 0 || reminder > 60) return { ok: false, field: 'reminderDays' }
  const taxMode = (TAX_MODES as readonly string[]).includes(String(input.taxMode)) ? input.taxMode : 'single'
  const limits: [string, string, number][] = [
    ['terms', 'terms', 4000], ['notes', 'notes', 2000], ['businessName', 'business_name', 200], ['businessAddress', 'business_address', 600],
    ['businessTaxId', 'business_tax_id', 40], ['businessPhone', 'business_phone', 40], ['businessEmail', 'business_email', 200], ['logoUrl', 'logo_url', 1000],
  ]
  const row: Record<string, unknown> = { prefix, validity_days: validity, reminder_days: reminder, tax_mode: taxMode }
  for (const [key, col, max] of limits) {
    const v = input[key] == null ? null : String(input[key]).trim() || null
    if (v && v.length > max) return { ok: false, field: key }
    row[col] = v
  }
  if (row.logo_url && !/^(\/api\/media\/|https:\/\/)/.test(String(row.logo_url))) return { ok: false, field: 'logoUrl' }
  return { ok: true, row }
}

// ------------------------------------------------------------
// The WhatsApp message
// ------------------------------------------------------------

export interface MessageWords {
  /** "Hi {name}, here is quotation {number} from {business}." */
  intro: (name: string | null, number: string, business: string) => string
  total: (amount: string) => string
  validUntil: (date: string) => string
  link: (url: string) => string
}

export function quoteMessage(args: { number: string; customer: string | null; business: string; total: string; validUntil: string | null; url: string }, words: MessageWords): string {
  const lines = [words.intro(args.customer, args.number, args.business), '', words.total(args.total)]
  if (args.validUntil) lines.push(words.validUntil(args.validUntil))
  lines.push('', words.link(args.url))
  return lines.join('\n').slice(0, 1024)
}

/** Quote-to-win numbers for a list of quotations (latest version of each). */
export function quoteStats(quotes: readonly Pick<Quote, 'status' | 'total' | 'currency' | 'parentId' | 'id'>[]): { sent: number; accepted: number; declined: number; waiting: number; winRate: number | null; acceptedValue: number } {
  const replaced = new Set(quotes.filter((q) => q.parentId).map((q) => q.parentId as string))
  const live = quotes.filter((q) => !replaced.has(q.id) && q.status !== 'draft' && q.status !== 'replaced')
  const accepted = live.filter((q) => q.status === 'accepted')
  const declined = live.filter((q) => q.status === 'declined').length
  const decided = accepted.length + declined + live.filter((q) => q.status === 'expired').length
  return {
    sent: live.length,
    accepted: accepted.length,
    declined,
    waiting: live.filter((q) => q.status === 'sent').length,
    winRate: decided ? Math.round((accepted.length / decided) * 100) : null,
    acceptedValue: accepted.reduce((s, q) => s + q.total, 0),
  }
}
