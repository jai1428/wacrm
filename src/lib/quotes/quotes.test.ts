import { describe, expect, it } from 'vitest'

import {
  checkQuote,
  checkSettings,
  computeTotals,
  draftRow,
  emptyLine,
  lineFromProduct,
  parseQuote,
  parseSettings,
  quoteLabel,
  quoteMessage,
  quoteStats,
  type QuoteLine,
} from './quotes'

const line = (o: Partial<QuoteLine> = {}): QuoteLine => ({ ...emptyLine(), name: 'Item', qty: 1, unitPrice: 100, ...o })
const C = '11111111-1111-4111-8111-111111111111'

describe('computeTotals', () => {
  it('adds lines, line discounts and tax', () => {
    const t = computeTotals([line({ qty: 2, unitPrice: 500, discountPct: 10, taxRate: 18 }), line({ qty: 1, unitPrice: 250, taxRate: 5 })])
    expect(t.subtotal).toBe(1250)
    expect(t.lineDiscounts).toBe(100)
    expect(t.taxable).toBe(1150)
    expect(t.taxes).toEqual([
      { kind: 'tax', rate: 5, base: 250, amount: 12.5 },
      { kind: 'tax', rate: 18, base: 900, amount: 162 },
    ])
    expect(t.total).toBe(1324.5)
    expect(t.lines[0]).toEqual({ gross: 1000, discount: 100, net: 900, tax: 162, total: 1062 })
  })

  it('shares an extra discount across lines before tax and adds shipping', () => {
    const t = computeTotals([line({ unitPrice: 300, taxRate: 18 }), line({ unitPrice: 100, taxRate: 0 })], { extraDiscount: 40, shipping: 50 })
    expect(t.extraDiscount).toBe(40)
    expect(t.lines.map((l) => l.net)).toEqual([270, 90])
    expect(t.taxTotal).toBe(48.6)
    expect(t.total).toBe(270 + 90 + 48.6 + 50)
  })

  it('never lets the extra discount go below zero, and the shares add up exactly', () => {
    const t = computeTotals([line({ unitPrice: 33.33 }), line({ unitPrice: 33.33 }), line({ unitPrice: 33.34 })], { extraDiscount: 10 })
    expect(t.lines.reduce((s, l) => s + l.net, 0)).toBeCloseTo(90, 10)
    expect(computeTotals([line({ unitPrice: 10 })], { extraDiscount: 500 }).total).toBe(0)
  })

  it('splits GST into CGST and SGST, or shows IGST, or no tax', () => {
    const lines = [line({ unitPrice: 1000, taxRate: 18 })]
    const split = computeTotals(lines, { taxMode: 'cgst_sgst' })
    expect(split.taxes).toEqual([
      { kind: 'cgst', rate: 9, base: 1000, amount: 90 },
      { kind: 'sgst', rate: 9, base: 1000, amount: 90 },
    ])
    expect(split.total).toBe(1180)
    expect(computeTotals(lines, { taxMode: 'igst' }).taxes[0]).toMatchObject({ kind: 'igst', rate: 18, amount: 180 })
    expect(computeTotals(lines, { taxMode: 'none' })).toMatchObject({ taxTotal: 0, total: 1000, taxes: [] })
  })

  it('keeps odd paise when splitting', () => {
    const t = computeTotals([line({ unitPrice: 10.05, taxRate: 18 })], { taxMode: 'cgst_sgst' })
    expect(t.taxes[0].amount + t.taxes[1].amount).toBeCloseTo(t.taxTotal, 10)
  })
})

describe('lineFromProduct', () => {
  it('starts at the minimum order and the catalog price', () => {
    expect(lineFromProduct({ id: 'p', name: 'Tiles', description: 'x'.repeat(300), unit: 'sq ft', price: 40, minOrder: 500, taxRate: 18, taxCode: '6907', priceType: 'range' }))
      .toMatchObject({ productId: 'p', qty: 500, unit: 'sq ft', unitPrice: 40, taxRate: 18, taxCode: '6907' })
    expect(lineFromProduct({ id: 'p', name: 'Sofa', description: null, unit: null, price: null, minOrder: null, taxRate: null, taxCode: null, priceType: 'on_request' }))
      .toMatchObject({ qty: 1, unitPrice: 0, taxRate: 0 })
  })
})

describe('checkQuote', () => {
  const defaults = { currency: 'INR', taxMode: 'single' as const }
  it('drops empty lines and tidies numbers', () => {
    const r = checkQuote({ contactId: C, items: [{ name: ' Rack ', qty: '2', unitPrice: '1,200', taxRate: '18%' }, { name: '', unitPrice: '' }] }, defaults)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.draft.items).toEqual([{ productId: null, name: 'Rack', description: null, qty: 2, unit: null, unitPrice: 1200, discountPct: 0, taxRate: 18, taxCode: null }])
      expect(draftRow(r.draft)).toMatchObject({ subtotal: 2400, tax_total: 432, total: 2832, currency: 'INR', tax_mode: 'single' })
    }
  })

  it('needs a contact and at least one good line', () => {
    const r = checkQuote({ items: [{ name: 'X', qty: 0, unitPrice: -1, discountPct: 120, taxRate: 200 }], validUntil: '2027-13-45' }, defaults)
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.errors.map((e) => e.error)).toEqual(expect.arrayContaining(['contactRequired', 'lineQty', 'linePrice', 'lineDiscount', 'lineTax', 'dateInvalid']))
    }
    const empty = checkQuote({ contactId: C, items: [] }, defaults)
    expect(!empty.ok && empty.errors[0].error).toBe('noLines')
  })
})

describe('settings', () => {
  it('reads defaults and checks the form', () => {
    expect(parseSettings(null)).toMatchObject({ prefix: 'Q', validityDays: 15, reminderDays: 3, taxMode: 'single' })
    expect(checkSettings({ prefix: 'GL', validityDays: 30, reminderDays: 0, taxMode: 'cgst_sgst', businessName: ' Growwlisting ' })).toMatchObject({
      ok: true,
      row: { prefix: 'GL', validity_days: 30, reminder_days: 0, tax_mode: 'cgst_sgst', business_name: 'Growwlisting' },
    })
    expect(checkSettings({ prefix: 'Bad prefix!', validityDays: 30, reminderDays: 3 })).toEqual({ ok: false, field: 'prefix' })
    expect(checkSettings({ prefix: 'Q', validityDays: 0, reminderDays: 3 })).toEqual({ ok: false, field: 'validityDays' })
    expect(checkSettings({ prefix: 'Q', validityDays: 15, reminderDays: 3, logoUrl: 'javascript:x' })).toEqual({ ok: false, field: 'logoUrl' })
  })
})

describe('labels, message and stats', () => {
  it('labels versions and writes the WhatsApp text', () => {
    expect(quoteLabel({ number: null, version: 1 }, 'Draft')).toBe('Draft')
    expect(quoteLabel({ number: 'Q-2027-0004', version: 2 }, 'Draft')).toBe('Q-2027-0004 v2')
    const text = quoteMessage(
      { number: 'Q-2027-0001', customer: 'Mohan', business: 'Growwlisting', total: '₹1,180', validUntil: '17 Jan 2027', url: 'https://x/q/abc' },
      { intro: (n, num, b) => `Hi ${n}, quotation ${num} from ${b}.`, total: (a) => `Total: ${a}`, validUntil: (d) => `Valid until ${d}`, link: (u) => `Open: ${u}` },
    )
    expect(text).toBe('Hi Mohan, quotation Q-2027-0001 from Growwlisting.\n\nTotal: ₹1,180\nValid until 17 Jan 2027\n\nOpen: https://x/q/abc')
  })

  it('counts quote-to-win on the latest version of each quotation', () => {
    const q = (id: string, status: string, total: number, parentId: string | null = null) => ({ id, status: status as never, total, currency: 'INR', parentId })
    const s = quoteStats([q('a', 'replaced', 100), q('a2', 'accepted', 120, 'a'), q('b', 'declined', 50), q('c', 'sent', 70), q('d', 'draft', 10), q('e', 'expired', 30)])
    expect(s).toEqual({ sent: 4, accepted: 1, declined: 1, waiting: 1, winRate: 33, acceptedValue: 120 })
  })

  it('reads a row', () => {
    const q = parseQuote({ id: 'q', contact_id: C, status: 'odd', items: [{ name: 'A', qty: '2', unitPrice: '5' }, { bad: 1 }], total: '10.5', contact: { name: 'Mohan', phone: '+91' } })
    expect(q).toMatchObject({ status: 'draft', total: 10.5, items: [{ name: 'A', qty: 2, unitPrice: 5 }], contact: { name: 'Mohan', phone: '+91' } })
  })
})
