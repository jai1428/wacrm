import { deflateRawSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'

import { buildWorkbook, crc32 } from '@/lib/reports/xlsx'
import { readXlsx } from './xlsx-read'

/** A minimal zip with deflated entries, like Excel writes. */
function deflatedZip(files: { name: string; text: string }[]): Uint8Array {
  const enc = new TextEncoder()
  const parts: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const f of files) {
    const name = enc.encode(f.name)
    const raw = enc.encode(f.text)
    const data = new Uint8Array(deflateRawSync(raw))
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(8, 8, true)
    local.setUint32(14, crc32(raw), true)
    local.setUint32(18, data.length, true)
    local.setUint32(22, raw.length, true)
    local.setUint16(26, name.length, true)
    parts.push(new Uint8Array(local.buffer), name, data)
    const cd = new DataView(new ArrayBuffer(46))
    cd.setUint32(0, 0x02014b50, true)
    cd.setUint16(10, 8, true)
    cd.setUint32(16, crc32(raw), true)
    cd.setUint32(20, data.length, true)
    cd.setUint32(24, raw.length, true)
    cd.setUint16(28, name.length, true)
    cd.setUint32(42, offset, true)
    central.push(new Uint8Array(cd.buffer), name)
    offset += 30 + name.length + data.length
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, files.length, true)
  end.setUint16(10, files.length, true)
  end.setUint32(12, cdSize, true)
  end.setUint32(16, offset, true)
  const all = [...parts, ...central, new Uint8Array(end.buffer)]
  const out = new Uint8Array(all.reduce((s, c) => s + c.length, 0))
  let p = 0
  for (const c of all) {
    out.set(c, p)
    p += c.length
  }
  return out
}

describe('readXlsx', () => {
  it('reads back a workbook this app writes', async () => {
    const bytes = buildWorkbook([{ name: 'Products', rows: [['Name', 'Price'], ['Steel rack <A&B>', 1250.5], ['Tiles', null]] }])
    const rows = await readXlsx(bytes)
    expect(rows[0]).toEqual(['Name', 'Price'])
    expect(rows[1]).toEqual(['Steel rack <A&B>', 1250.5])
    expect(rows[2][0]).toBe('Tiles')
  })

  it('reads an Excel-style file: deflated, shared strings, gaps, booleans and unicode', async () => {
    const files = [
      { name: 'xl/workbook.xml', text: '<workbook xmlns:r="x"><sheets><sheet name="Items" sheetId="1" r:id="rId7"/></sheets></workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', text: '<Relationships><Relationship Id="rId7" Type="ws" Target="worksheets/items.xml"/></Relationships>' },
      { name: 'xl/sharedStrings.xml', text: '<sst><si><t>Name</t></si><si><r><t>Stee</t></r><r><t xml:space="preserve">l rack</t></r></si><si><t>मसाला &amp; tea</t></si></sst>' },
      {
        name: 'xl/worksheets/items.xml',
        text:
          '<worksheet><sheetData>' +
          '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Active</t></is></c></row>' +
          '<row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3"><v>99.5</v></c><c r="C3" t="b"><v>1</v></c></row>' +
          '<row r="4"><c r="A4" t="s"><v>2</v></c><c r="B4" t="str"><f>A1</f><v>On request</v></c></row>' +
          '</sheetData></worksheet>',
      },
    ]
    const rows = await readXlsx(deflatedZip(files))
    expect(rows[0]).toEqual(['Name', null, 'Active'])
    expect(rows[1]).toEqual([])
    expect(rows[2]).toEqual(['Steel rack', 99.5, 'TRUE'])
    expect(rows[3]).toEqual(['मसाला & tea', 'On request'])
  })

  it('rejects something that is not a spreadsheet', async () => {
    await expect(readXlsx(new TextEncoder().encode('name,price\nA,1'))).rejects.toThrow()
  })
})
