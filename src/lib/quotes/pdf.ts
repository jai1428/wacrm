/**
 * The quotation PDF, written by hand (no PDF library): A4 pages, text in
 * an embedded TrueType font so ₹ and other symbols print, thin lines and
 * shaded bars. Without a font it falls back to Helvetica and writes
 * "Rs." for ₹. Server only (uses zlib).
 */

import { deflateSync } from 'node:zlib'

import { fitLogo, type JpegImage } from './logo'
import type { TrueType } from './ttf'

const PAGE_W = 595.28
const PAGE_H = 841.89
const MARGIN = 40

// Helvetica widths for characters 32–126 (per 1000 units), for the fallback.
const HELV = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584,
  584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278,
  278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500,
  500, 334, 260, 334, 584,
]

/** Text the fallback font can print (printable ASCII only). */
export function toAscii(s: string): string {
  return s
    .replace(/₹\s?/g, 'Rs. ')
    .replace(/[–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/•/g, '-')
    .replace(/…/g, '...')
    .replace(/\u00a0/g, ' ')
    .replace(/[^\x20-\x7e]/g, '?')
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
const fmt = (n: number) => (Math.round(n * 100) / 100).toString()

export interface TextStyle {
  size?: number
  bold?: boolean
  gray?: number
  align?: 'left' | 'right' | 'center'
}

export class PdfWriter {
  private pages: string[][] = []
  private current = 0
  private used = new Map<number, number>()
  private readonly font: TrueType | null
  private img: JpegImage | null = null

  constructor(font: TrueType | null) {
    this.font = font
    this.addPage()
  }

  get pageCount() {
    return this.pages.length
  }

  addPage() {
    this.pages.push([])
    this.current = this.pages.length - 1
  }

  private get ops() {
    return this.pages[this.current]
  }

  /** Draws on every page in turn (footers), then carries on on the last page. */
  eachPage(draw: (page: number, total: number) => void) {
    const total = this.pages.length
    for (let i = 0; i < total; i++) {
      this.current = i
      draw(i + 1, total)
    }
    this.current = this.pages.length - 1
  }

  /** Width of text in points. */
  width(text: string, size = 10): number {
    if (!this.font) {
      let w = 0
      for (const ch of toAscii(text)) w += HELV[ch.charCodeAt(0) - 32] ?? 556
      return (w * size) / 1000
    }
    let w = 0
    for (const ch of text) {
      let g = this.font.glyphId(ch.codePointAt(0) ?? 63)
      if (!g) g = this.font.glyphId(63)
      w += this.font.advance(g)
    }
    return (w * size) / this.font.unitsPerEm
  }

  private encode(text: string): string {
    if (!this.font) return `(${esc(toAscii(text))})`
    let hex = ''
    for (const ch of text) {
      const cp = ch.codePointAt(0) ?? 63
      let g = this.font.glyphId(cp)
      if (!g) g = this.font.glyphId(63)
      if (!this.used.has(g)) this.used.set(g, g === this.font.glyphId(63) && cp !== 63 ? 63 : cp)
      hex += g.toString(16).padStart(4, '0')
    }
    return `<${hex}>`
  }

  /** Text with its top at `top` (points from the top of the page). */
  text(x: number, top: number, text: string, style: TextStyle = {}) {
    if (!text) return
    const size = style.size ?? 10
    const w = this.width(text, size)
    const left = style.align === 'right' ? x - w : style.align === 'center' ? x - w / 2 : x
    const baseline = PAGE_H - top - size * 0.8
    const gray = style.gray ?? 0
    const bold = style.bold ? `2 Tr ${fmt(size * 0.035)} w ${fmt(gray)} G ` : '0 Tr '
    this.ops.push(`BT /F1 ${fmt(size)} Tf ${bold}${fmt(gray)} g ${fmt(left)} ${fmt(baseline)} Td ${this.encode(text)} Tj ET`)
  }

  line(x1: number, top1: number, x2: number, top2: number, width = 0.5, gray = 0.75) {
    this.ops.push(`${fmt(width)} w ${fmt(gray)} G ${fmt(x1)} ${fmt(PAGE_H - top1)} m ${fmt(x2)} ${fmt(PAGE_H - top2)} l S`)
  }

  rect(x: number, top: number, w: number, h: number, gray = 0.95) {
    this.ops.push(`${fmt(gray)} g ${fmt(x)} ${fmt(PAGE_H - top - h)} ${fmt(w)} ${fmt(h)} re f`)
  }

  /** A JPEG with its top-left at (x, top), drawn w × h points. One image per document (the logo). */
  image(x: number, top: number, w: number, h: number, img: JpegImage) {
    this.img = img
    this.ops.push(`q ${fmt(w)} 0 0 ${fmt(h)} ${fmt(x)} ${fmt(PAGE_H - top - h)} cm /Im1 Do Q`)
  }

  /** Splits text into lines no wider than `maxWidth`. */
  wrap(text: string, maxWidth: number, size = 10): string[] {
    const out: string[] = []
    for (const para of text.replace(/\r/g, '').split('\n')) {
      let line = ''
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const next = line ? `${line} ${word}` : word
        if (this.width(next, size) <= maxWidth) {
          line = next
          continue
        }
        if (line) out.push(line)
        // A word longer than the line is broken.
        let rest = word
        while (this.width(rest, size) > maxWidth && rest.length > 1) {
          let cut = rest.length - 1
          while (cut > 1 && this.width(rest.slice(0, cut), size) > maxWidth) cut--
          out.push(rest.slice(0, cut))
          rest = rest.slice(cut)
        }
        line = rest
      }
      out.push(line)
    }
    return out
  }

  build(info: { title: string }): Uint8Array {
    const objects: (string | Uint8Array)[] = []
    const add = (o: string | Uint8Array) => {
      objects.push(o)
      return objects.length
    }
    const stream = (dict: string, data: Uint8Array) => {
      const head = new TextEncoder().encode(`<< ${dict} /Length ${data.length} /Filter /FlateDecode >>\nstream\n`)
      const tail = new TextEncoder().encode('\nendstream')
      const out = new Uint8Array(head.length + data.length + tail.length)
      out.set(head)
      out.set(data, head.length)
      out.set(tail, head.length + data.length)
      return out
    }
    const deflate = (s: string | Uint8Array) => new Uint8Array(deflateSync(typeof s === 'string' ? Buffer.from(s, 'latin1') : s))

    const catalog = add('') // filled below
    const pagesObj = add('')
    let fontObj: number
    if (this.font) {
      const f = this.font
      const scale = 1000 / f.unitsPerEm
      const fontFile = add(stream(`/Length1 ${f.bytes.length}`, deflate(f.bytes)))
      const descriptor = add(
        `<< /Type /FontDescriptor /FontName /Quote+Sans /Flags 32 /FontBBox [${f.bbox.map((v) => Math.round(v * scale)).join(' ')}] /ItalicAngle 0 /Ascent ${Math.round(f.ascent * scale)} /Descent ${Math.round(f.descent * scale)} /CapHeight ${Math.round(f.ascent * scale * 0.7)} /StemV 80 /FontFile2 ${fontFile} 0 R >>`,
      )
      const gids = [...this.used.keys()].sort((a, b) => a - b)
      const widths = gids.map((g) => `${g} [${Math.round(f.advance(g) * scale)}]`).join(' ')
      const cid = add(
        `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Quote+Sans /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptor} 0 R /DW 600 /W [${widths}] /CIDToGIDMap /Identity >>`,
      )
      const hex4 = (n: number) => n.toString(16).padStart(4, '0')
      const utf16 = (cp: number) => (cp > 0xffff ? hex4(0xd800 + ((cp - 0x10000) >> 10)) + hex4(0xdc00 + ((cp - 0x10000) & 0x3ff)) : hex4(cp))
      const maps: string[] = []
      for (let i = 0; i < gids.length; i += 100) {
        const chunk = gids.slice(i, i + 100)
        maps.push(`${chunk.length} beginbfchar\n${chunk.map((g) => `<${hex4(g)}> <${utf16(this.used.get(g) ?? 63)}>`).join('\n')}\nendbfchar`)
      }
      const cmap =
        '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /Quote-UCS def /CMapType 2 def\n1 begincodespacerange <0000> <FFFF> endcodespacerange\n' +
        maps.join('\n') +
        '\nendcmap CMapName currentdict /CMap defineresource pop end end'
      const toUnicode = add(stream('', deflate(cmap)))
      fontObj = add(`<< /Type /Font /Subtype /Type0 /BaseFont /Quote+Sans /Encoding /Identity-H /DescendantFonts [${cid} 0 R] /ToUnicode ${toUnicode} 0 R >>`)
    } else {
      fontObj = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
    }
    let imageRes = ''
    if (this.img) {
      const im = this.img
      const head = new TextEncoder().encode(
        `<< /Type /XObject /Subtype /Image /Width ${im.width} /Height ${im.height} /ColorSpace /${im.components === 1 ? 'DeviceGray' : 'DeviceRGB'} /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.length} >>\nstream\n`,
      )
      const tail = new TextEncoder().encode('\nendstream')
      const out = new Uint8Array(head.length + im.bytes.length + tail.length)
      out.set(head)
      out.set(im.bytes, head.length)
      out.set(tail, head.length + im.bytes.length)
      imageRes = ` /XObject << /Im1 ${add(out)} 0 R >>`
    }
    const pageRefs: number[] = []
    for (const ops of this.pages) {
      const content = add(stream('', deflate(ops.join('\n'))))
      pageRefs.push(
        add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 ${fontObj} 0 R >>${imageRes} >> /Contents ${content} 0 R >>`),
      )
    }
    objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`
    objects[pagesObj - 1] = `<< /Type /Pages /Kids [${pageRefs.map((r) => `${r} 0 R`).join(' ')}] /Count ${pageRefs.length} >>`
    const infoObj = add(`<< /Title (${esc(toAscii(info.title))}) /Producer (Quotation) >>`)

    const enc = new TextEncoder()
    const chunks: Uint8Array[] = [enc.encode('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n')]
    let offset = chunks[0].length
    const offsets: number[] = []
    objects.forEach((o, i) => {
      offsets.push(offset)
      const head = enc.encode(`${i + 1} 0 obj\n`)
      const body = typeof o === 'string' ? enc.encode(o) : o
      const tail = enc.encode('\nendobj\n')
      chunks.push(head, body, tail)
      offset += head.length + body.length + tail.length
    })
    const xref =
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
      offsets.map((o) => `${o.toString().padStart(10, '0')} 00000 n \n`).join('') +
      `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${infoObj} 0 R >>\nstartxref\n${offset}\n%%EOF\n`
    chunks.push(enc.encode(xref))
    const out = new Uint8Array(chunks.reduce((s, c) => s + c.length, 0))
    let p = 0
    for (const c of chunks) {
      out.set(c, p)
      p += c.length
    }
    return out
  }
}

// ------------------------------------------------------------
// The quotation layout
// ------------------------------------------------------------

export interface PdfLine {
  name: string
  description: string | null
  qty: string
  rate: string
  discount: string
  tax: string
  amount: string
}

export interface PdfQuote {
  title: string
  heading: string
  number: string
  business: { name: string | null; lines: string[] }
  /** The workspace logo, top left. */
  logo?: JpegImage | null
  customer: { lines: string[] }
  meta: [string, string][]
  subject: string | null
  columns: { item: string; qty: string; rate: string; discount: string; tax: string; amount: string }
  lines: PdfLine[]
  totals: { label: string; value: string; strong?: boolean }[]
  sections: { heading: string; text: string }[]
  footer: string
  /** "Page {n} of {total}" */
  pageLabel: (n: number, total: number) => string
}

export function renderQuotePdf(q: PdfQuote, font: TrueType | null): Uint8Array {
  const pdf = new PdfWriter(font)
  const right = PAGE_W - MARGIN
  const bottom = PAGE_H - 56
  let y = MARGIN

  // Logo and business on the left, the quotation's number and dates on the right.
  let ly = y
  if (q.logo) {
    const { w, h } = fitLogo(q.logo.width, q.logo.height, 170, 48)
    pdf.image(MARGIN, y, w, h, q.logo)
    ly += h + 10
  }
  if (q.business.name) {
    pdf.text(MARGIN, ly, q.business.name, { size: q.logo ? 13 : 16, bold: true })
    ly += q.logo ? 19 : 24
  }
  pdf.text(right, y, q.heading, { size: 18, bold: true, align: 'right', gray: 0.25 })
  for (const l of q.business.lines) {
    for (const w of pdf.wrap(l, 280, 9)) {
      pdf.text(MARGIN, ly, w, { size: 9, gray: 0.3 })
      ly += 12
    }
  }
  let ry = y + 26
  for (const [k, v] of q.meta) {
    pdf.text(right - 110, ry, k, { size: 9, gray: 0.4, align: 'right' })
    pdf.text(right, ry, v, { size: 9, bold: true, align: 'right' })
    ry += 13
  }
  y = Math.max(ly, ry) + 14
  pdf.line(MARGIN, y, right, y, 0.8, 0.8)
  y += 12

  // Customer.
  for (const [i, l] of q.customer.lines.entries()) {
    pdf.text(MARGIN, y, l, { size: i === 0 ? 9 : i === 1 ? 11 : 9, bold: i === 1, gray: i === 0 ? 0.45 : 0 })
    y += i === 1 ? 15 : 12
  }
  y += 6
  if (q.subject) {
    for (const w of pdf.wrap(q.subject, right - MARGIN, 11)) {
      pdf.text(MARGIN, y, w, { size: 11, bold: true })
      y += 15
    }
    y += 4
  }

  // Lines table.
  const col = { no: MARGIN + 4, item: MARGIN + 24, qty: MARGIN + 300, rate: MARGIN + 365, disc: MARGIN + 405, tax: MARGIN + 445, amount: right - 4 }
  const itemWidth = col.qty - 50 - col.item
  const header = () => {
    pdf.rect(MARGIN, y, right - MARGIN, 20, 0.93)
    const t = y + 6
    pdf.text(col.no, t, '#', { size: 8, bold: true, gray: 0.3 })
    pdf.text(col.item, t, q.columns.item, { size: 8, bold: true, gray: 0.3 })
    pdf.text(col.qty, t, q.columns.qty, { size: 8, bold: true, gray: 0.3, align: 'right' })
    pdf.text(col.rate, t, q.columns.rate, { size: 8, bold: true, gray: 0.3, align: 'right' })
    pdf.text(col.disc, t, q.columns.discount, { size: 8, bold: true, gray: 0.3, align: 'right' })
    pdf.text(col.tax, t, q.columns.tax, { size: 8, bold: true, gray: 0.3, align: 'right' })
    pdf.text(col.amount, t, q.columns.amount, { size: 8, bold: true, gray: 0.3, align: 'right' })
    y += 24
  }
  const newPage = () => {
    pdf.addPage()
    y = MARGIN
  }
  header()
  q.lines.forEach((l, i) => {
    const nameLines = pdf.wrap(l.name, itemWidth, 9.5)
    const descLines = l.description ? pdf.wrap(l.description, itemWidth, 8) : []
    const h = nameLines.length * 12 + descLines.length * 10 + 8
    if (y + h > bottom) {
      newPage()
      header()
    }
    pdf.text(col.no, y, String(i + 1), { size: 9, gray: 0.4 })
    pdf.text(col.qty, y, l.qty, { size: 9, align: 'right' })
    pdf.text(col.rate, y, l.rate, { size: 9, align: 'right' })
    pdf.text(col.disc, y, l.discount, { size: 9, align: 'right', gray: 0.35 })
    pdf.text(col.tax, y, l.tax, { size: 9, align: 'right', gray: 0.35 })
    pdf.text(col.amount, y, l.amount, { size: 9, align: 'right', bold: true })
    let ty = y
    for (const n of nameLines) {
      pdf.text(col.item, ty, n, { size: 9.5 })
      ty += 12
    }
    for (const d of descLines) {
      pdf.text(col.item, ty, d, { size: 8, gray: 0.45 })
      ty += 10
    }
    y = ty + 4
    pdf.line(MARGIN, y, right, y, 0.4, 0.88)
    y += 6
  })

  // Totals on the right.
  const totalsHeight = q.totals.length * 16 + 10
  if (y + totalsHeight > bottom) newPage()
  y += 4
  for (const t of q.totals) {
    if (t.strong) {
      pdf.rect(right - 230, y - 4, 230, 22, 0.93)
      y += 1
    }
    pdf.text(right - 110, y, t.label, { size: t.strong ? 11 : 9, bold: t.strong, gray: t.strong ? 0 : 0.35, align: 'right' })
    pdf.text(col.amount, y, t.value, { size: t.strong ? 11 : 9, bold: t.strong, align: 'right' })
    y += t.strong ? 22 : 16
  }
  y += 10

  // Notes and terms.
  for (const s of q.sections) {
    if (!s.text) continue
    const lines = pdf.wrap(s.text, right - MARGIN, 8.5)
    if (y + 16 + Math.min(lines.length, 3) * 11 > bottom) newPage()
    pdf.text(MARGIN, y, s.heading, { size: 9, bold: true })
    y += 14
    for (const l of lines) {
      if (y + 11 > bottom) newPage()
      pdf.text(MARGIN, y, l, { size: 8.5, gray: 0.3 })
      y += 11
    }
    y += 8
  }

  // Footer on every page.
  pdf.eachPage((n, total) => {
    const footerY = PAGE_H - 34
    pdf.line(MARGIN, footerY - 8, right, footerY - 8, 0.4, 0.85)
    if (q.footer) pdf.text(MARGIN, footerY, q.footer, { size: 7.5, gray: 0.5 })
    pdf.text(right, footerY, q.pageLabel(n, total), { size: 7.5, gray: 0.5, align: 'right' })
  })
  return pdf.build({ title: q.title })
}
