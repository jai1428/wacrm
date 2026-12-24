import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildZip, crc32, csvCell, toCsv } from './zip'

describe('crc32', () => {
  it('matches the known value', () => {
    expect(crc32(Buffer.from('123456789'))).toBe(0xcbf43926)
  })
})

describe('buildZip', () => {
  it('writes an archive that unzip can read', () => {
    const zip = buildZip([
      { name: 'a.csv', data: 'name,phone\r\nरमेश,+91 98\r\n' },
      { name: 'b.txt', data: 'x'.repeat(10_000) },
    ])
    const dir = mkdtempSync(join(tmpdir(), 'zip-'))
    const file = join(dir, 'out.zip')
    writeFileSync(file, zip)
    let python = true
    try {
      execFileSync('python3', ['-c', `import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; z.extractall(sys.argv[2])`, file, dir])
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') python = false
      else throw err
    }
    if (python) {
      expect(readFileSync(join(dir, 'a.csv'), 'utf8')).toBe('name,phone\r\nरमेश,+91 98\r\n')
      expect(readFileSync(join(dir, 'b.txt'), 'utf8').length).toBe(10_000)
    }
    expect(zip.readUInt32LE(0)).toBe(0x04034b50)
  })
})

describe('csv', () => {
  it('quotes and defuses formulas', () => {
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell('=HYPERLINK()')).toBe("'=HYPERLINK()")
    expect(csvCell('+91 98765 43210')).toBe('+91 98765 43210')
    expect(csvCell('-12.5')).toBe('-12.5')
    expect(csvCell(null)).toBe('')
    expect(csvCell({ a: 1 })).toBe('"{""a"":1}"')
  })
  it('writes a header and rows with a BOM', () => {
    expect(toCsv(['a', 'b'], [{ a: 1, b: 'x' }])).toBe('\ufeffa,b\r\n1,x\r\n')
  })
})
