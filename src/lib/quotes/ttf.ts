/**
 * Just enough of a TrueType reader to put text in a PDF: which glyph a
 * character uses (cmap formats 4 and 12), how wide each glyph is
 * (hmtx), and the font's size box. No shaping: fine for Latin text,
 * numbers and symbols such as ₹ and €.
 */

export interface TrueType {
  bytes: Uint8Array
  unitsPerEm: number
  ascent: number
  descent: number
  bbox: [number, number, number, number]
  glyphId(codePoint: number): number
  advance(glyphId: number): number
}

export function parseTrueType(bytes: Uint8Array): TrueType {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u16 = (o: number) => view.getUint16(o)
  const i16 = (o: number) => view.getInt16(o)
  const u32 = (o: number) => view.getUint32(o)
  const tables = new Map<string, number>()
  const count = u16(4)
  for (let i = 0; i < count; i++) {
    const rec = 12 + i * 16
    const tag = String.fromCharCode(bytes[rec], bytes[rec + 1], bytes[rec + 2], bytes[rec + 3])
    tables.set(tag, u32(rec + 8))
  }
  const need = (t: string) => {
    const o = tables.get(t)
    if (o == null) throw new Error(`font has no ${t} table`)
    return o
  }
  const head = need('head')
  const unitsPerEm = u16(head + 18)
  const bbox: [number, number, number, number] = [i16(head + 36), i16(head + 38), i16(head + 40), i16(head + 42)]
  const hhea = need('hhea')
  const ascent = i16(hhea + 4)
  const descent = i16(hhea + 6)
  const numberOfHMetrics = u16(hhea + 34)
  const hmtx = need('hmtx')
  const lastAdvance = u16(hmtx + (numberOfHMetrics - 1) * 4)

  // Prefer a Unicode subtable: format 12 (full range), else format 4 (BMP).
  const cmap = need('cmap')
  let f4 = -1
  let f12 = -1
  for (let i = 0; i < u16(cmap + 2); i++) {
    const rec = cmap + 4 + i * 8
    const platform = u16(rec)
    const encoding = u16(rec + 2)
    const sub = cmap + u32(rec + 4)
    const format = u16(sub)
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10))
    if (!unicode) continue
    if (format === 12 && f12 < 0) f12 = sub
    if (format === 4 && f4 < 0) f4 = sub
  }
  if (f4 < 0 && f12 < 0) throw new Error('font has no Unicode cmap')

  const cache = new Map<number, number>()
  const lookup12 = (cp: number): number => {
    const groups = u32(f12 + 12)
    let lo = 0
    let hi = groups - 1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      const g = f12 + 16 + mid * 12
      const start = u32(g)
      const end = u32(g + 4)
      if (cp < start) hi = mid - 1
      else if (cp > end) lo = mid + 1
      else return u32(g + 8) + (cp - start)
    }
    return 0
  }
  const lookup4 = (cp: number): number => {
    if (cp > 0xffff) return 0
    const segX2 = u16(f4 + 6)
    const ends = f4 + 14
    const starts = ends + segX2 + 2
    const deltas = starts + segX2
    const offsets = deltas + segX2
    for (let s = 0; s < segX2; s += 2) {
      const end = u16(ends + s)
      if (cp > end) continue
      const start = u16(starts + s)
      if (cp < start) return 0
      const delta = i16(deltas + s)
      const ro = u16(offsets + s)
      if (ro === 0) return (cp + delta) & 0xffff
      const g = u16(offsets + s + ro + (cp - start) * 2)
      return g === 0 ? 0 : (g + delta) & 0xffff
    }
    return 0
  }

  return {
    bytes,
    unitsPerEm,
    ascent,
    descent,
    bbox,
    glyphId(cp) {
      let g = cache.get(cp)
      if (g == null) {
        g = f12 >= 0 ? lookup12(cp) : lookup4(cp)
        cache.set(cp, g)
      }
      return g
    },
    advance(gid) {
      return gid < numberOfHMetrics ? u16(hmtx + gid * 4) : lastAdvance
    },
  }
}
