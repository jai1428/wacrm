import { existsSync, readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'

import { PdfWriter, renderQuotePdf, toAscii, type PdfQuote } from './pdf'
import { parseTrueType } from './ttf'

const FONT = '/tmp/fonttest/node_modules/dejavu-fonts-ttf/ttf/DejaVuSans.ttf'

const doc = (lines = 3): PdfQuote => ({
  title: 'Quotation Q-1',
  heading: 'QUOTATION',
  number: 'Q-1',
  business: { name: 'Acme (India)', lines: ['12 MG Road'] },
  customer: { lines: ['Quotation for', 'Mohan'] },
  meta: [['Number', 'Q-1']],
  subject: null,
  columns: { item: 'Item', qty: 'Qty', rate: 'Rate', discount: 'Disc.', tax: 'GST', amount: 'Amount' },
  lines: Array.from({ length: lines }, (_, i) => ({ name: `Item ${i} (large)`, description: null, qty: '1', rate: '₹100', discount: '–', tax: '18%', amount: '₹100' })),
  totals: [{ label: 'Total', value: '₹118', strong: true }],
  sections: [{ heading: 'Terms', text: 'Pay in 30 days.' }],
  footer: 'Acme',
  pageLabel: (n, t) => `Page ${n} of ${t}`,
})

/** Text inside the page streams (decompressed). */
function pageText(pdf: Uint8Array): string {
  const s = Buffer.from(pdf).toString('latin1')
  let out = ''
  const re = /stream\n([\s\S]*?)\nendstream/g
  let m: RegExpExecArray | null
  while ((m = re.exec(s))) {
    try {
      out += inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1')
    } catch {
      /* font data */
    }
  }
  return out
}

describe('quotation PDF', () => {
  it('writes a valid PDF with the fallback font, escaping brackets and writing Rs. for ₹', () => {
    const pdf = renderQuotePdf(doc(), null)
    const s = Buffer.from(pdf).toString('latin1')
    expect(s.startsWith('%PDF-1.7')).toBe(true)
    expect(s.trimEnd().endsWith('%%EOF')).toBe(true)
    expect(s).toContain('/BaseFont /Helvetica')
    const text = pageText(pdf)
    expect(text).toContain('(Acme \\(India\\))')
    expect(text).toContain('(Rs. 100)')
    expect(text).toContain('(Page 1 of 1)')
    // The xref offsets point at the objects.
    const startxref = Number(/startxref\n(\d+)/.exec(s)?.[1])
    expect(s.slice(startxref, startxref + 4)).toBe('xref')
    const first = /0000000000 65535 f \n(\d{10})/.exec(s)?.[1]
    expect(s.slice(Number(first), Number(first) + 7)).toBe('1 0 obj')
  })

  it('adds pages for long quotations, with a footer on each', () => {
    const text = pageText(renderQuotePdf(doc(80), null))
    expect(text).toContain('(Page 1 of 3)')
    expect(text).toContain('(Page 3 of 3)')
  })

  it('wraps text to the width', () => {
    const w = new PdfWriter(null)
    const lines = w.wrap('one two three four five six seven eight nine ten', 60, 10)
    expect(lines.length).toBeGreaterThan(2)
    for (const l of lines) expect(w.width(l, 10)).toBeLessThanOrEqual(60)
    expect(w.wrap('Supercalifragilisticexpialidocious', 40, 10).every((l) => w.width(l, 10) <= 40)).toBe(true)
    expect(toAscii('₹1,200 – “ok” …')).toBe('Rs. 1,200 - "ok" ...')
  })

  it.skipIf(!existsSync(FONT))('embeds a TrueType font so ₹ prints', () => {
    const font = parseTrueType(new Uint8Array(readFileSync(FONT)))
    expect(font.glyphId(0x20b9)).toBeGreaterThan(0)
    expect(font.glyphId(0x41)).toBeGreaterThan(0)
    const pdf = renderQuotePdf(doc(), font)
    const s = Buffer.from(pdf).toString('latin1')
    expect(s).toContain('/Subtype /CIDFontType2')
    expect(s).toContain('/ToUnicode')
    const rupee = font.glyphId(0x20b9).toString(16).padStart(4, '0')
    expect(pageText(pdf)).toContain(rupee)
  })
})
