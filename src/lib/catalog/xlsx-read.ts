/**
 * Reads the first sheet of an Excel (.xlsx) file into rows of cells, in
 * the browser, with no library: an .xlsx file is a zip of XML files.
 * Handles stored and deflated zip entries, shared strings, inline
 * strings, numbers and booleans. Formulas give their last saved value.
 */

import type { Cell } from './products'

interface Entry {
  name: string
  method: number
  compressedSize: number
  offset: number
}

function entries(bytes: Uint8Array): Entry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // End of central directory: last 22+ bytes, signature 0x06054b50.
  let eocd = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('not an xlsx file')
  const count = view.getUint16(eocd + 10, true)
  let p = view.getUint32(eocd + 16, true)
  const dec = new TextDecoder()
  const out: Entry[] = []
  for (let i = 0; i < count; i++) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new Error('broken xlsx file')
    const method = view.getUint16(p + 10, true)
    const compressedSize = view.getUint32(p + 20, true)
    const nameLen = view.getUint16(p + 28, true)
    const extraLen = view.getUint16(p + 30, true)
    const commentLen = view.getUint16(p + 32, true)
    const offset = view.getUint32(p + 42, true)
    out.push({ name: dec.decode(bytes.subarray(p + 46, p + 46 + nameLen)), method, compressedSize, offset })
    p += 46 + nameLen + extraLen + commentLen
  }
  return out
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

async function read(bytes: Uint8Array, e: Entry): Promise<string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const nameLen = view.getUint16(e.offset + 26, true)
  const extraLen = view.getUint16(e.offset + 28, true)
  const start = e.offset + 30 + nameLen + extraLen
  const raw = bytes.subarray(start, start + e.compressedSize)
  const data = e.method === 0 ? raw : e.method === 8 ? await inflate(raw) : null
  if (!data) throw new Error('unsupported xlsx compression')
  return new TextDecoder().decode(data)
}

const unescape = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, '&')

/** All text runs inside one <si> or <is> element. */
const textOf = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unescape(m[1])).join('')

/** "C12" → column index 2. */
function columnIndex(ref: string): number {
  const letters = /^[A-Z]+/i.exec(ref)?.[0].toUpperCase() ?? 'A'
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

/** Most rows read, so a huge sheet can't freeze the page. */
export const MAX_XLSX_ROWS = 5000

export async function readXlsx(bytes: Uint8Array): Promise<Cell[][]> {
  const list = entries(bytes)
  const find = (name: string) => list.find((e) => e.name === name)
  // The first sheet in the workbook's order.
  let sheetPath = 'xl/worksheets/sheet1.xml'
  const wb = find('xl/workbook.xml')
  const rels = find('xl/_rels/workbook.xml.rels')
  if (wb && rels) {
    const [wbXml, relsXml] = await Promise.all([read(bytes, wb), read(bytes, rels)])
    const rid = /<sheet\b[^>]*\br:id="([^"]+)"/.exec(wbXml)?.[1]
    const target = rid ? new RegExp(`<Relationship\\b[^>]*\\bId="${rid}"[^>]*\\bTarget="([^"]+)"`).exec(relsXml)?.[1] ??
      new RegExp(`<Relationship\\b[^>]*\\bTarget="([^"]+)"[^>]*\\bId="${rid}"`).exec(relsXml)?.[1] : null
    if (target) sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`
  }
  const sheet = find(sheetPath) ?? list.find((e) => /^xl\/worksheets\/[^/]+\.xml$/.test(e.name))
  if (!sheet) throw new Error('the file has no sheet')
  const sst = find('xl/sharedStrings.xml')
  const shared = sst ? [...(await read(bytes, sst)).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1])) : []
  const xml = await read(bytes, sheet)

  const rows: Cell[][] = []
  for (const rm of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>|<row\b([^>]*)\/>/g)) {
    const attrs = rm[1] ?? rm[3] ?? ''
    const r = Number(/\br="(\d+)"/.exec(attrs)?.[1] ?? rows.length + 1) - 1
    if (r >= MAX_XLSX_ROWS) break
    const row: Cell[] = []
    for (const cm of (rm[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ca = cm[1]
      const body = cm[2] ?? ''
      const ref = /\br="([A-Z]+\d*)"/i.exec(ca)?.[1]
      const col = ref ? columnIndex(ref) : row.length
      const type = /\bt="([^"]+)"/.exec(ca)?.[1]
      const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1]
      let value: Cell = null
      if (type === 's' && v != null) value = shared[Number(v)] ?? null
      else if (type === 'inlineStr') value = textOf(body)
      else if (type === 'str' || type === 'e') value = v != null ? unescape(v) : null
      else if (type === 'b') value = v === '1' ? 'TRUE' : 'FALSE'
      else if (v != null) value = Number.isFinite(Number(v)) ? Number(v) : unescape(v)
      while (row.length < col) row.push(null)
      row[col] = value === '' ? null : value
    }
    while (rows.length < r) rows.push([])
    rows[r] = row
  }
  return rows
}
