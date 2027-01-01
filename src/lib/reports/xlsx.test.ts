import { writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { toCsv } from './report'
import { buildWorkbook, crc32, parseCsv, sheetNames } from './xlsx'

describe('parseCsv', () => {
  it('reads what toCsv writes', () => {
    const csv = toCsv(['Name', 'Leads', 'Note'], [['Asha, "A"', 12, 'line\nbreak'], ['Ravi', 0.5, ''], ['007', -3, null]])
    expect(parseCsv(csv)).toEqual([
      ['Name', 'Leads', 'Note'],
      ['Asha, "A"', 12, 'line\nbreak'],
      ['Ravi', 0.5, null],
      ['007', -3, null],
    ])
  })
})

describe('sheetNames', () => {
  it('makes valid, unique names', () => {
    expect(sheetNames(['Lead sources', 'Lead sources', 'A/B: test?', '', 'x'.repeat(40)])).toEqual([
      'Lead sources',
      'Lead sources (2)',
      'A B test',
      'Sheet 4',
      'x'.repeat(31),
    ])
  })
})

describe('buildWorkbook', () => {
  it('writes a valid zip', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
    const bytes = buildWorkbook([
      { name: 'Headline', rows: [['Metric', 'This period'], ['New leads', 423], ['Cost <per> lead & "more"', 56.2]] },
      { name: 'Teammates', rows: [['Teammate', 'Replies'], ['जयदीप', 11]] },
    ])
    const view = new DataView(bytes.buffer)
    expect(view.getUint32(0, true)).toBe(0x04034b50)
    expect(view.getUint32(bytes.length - 22, true)).toBe(0x06054b50)
    // Let the Python check open it when it's asked to.
    if (process.env.XLSX_OUT) writeFileSync(process.env.XLSX_OUT, bytes)
  })
})
