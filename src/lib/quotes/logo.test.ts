import { describe, expect, it } from 'vitest'

import { fitLogo, jpegInfo, loadQuoteLogo } from './logo'
import { renderQuotePdf, type PdfQuote } from './pdf'

/** A JPEG header: APP0 then a baseline SOF0 of width × height with `components` channels. */
export function fakeJpeg(width: number, height: number, components = 3): Uint8Array {
  const app0 = [0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]
  const sof = [0xff, 0xc0, 0x00, 8 + components * 3, 0x08, height >> 8, height & 255, width >> 8, width & 255, components]
  for (let c = 0; c < components; c++) sof.push(c + 1, 0x11, 0)
  return new Uint8Array([0xff, 0xd8, ...app0, ...sof, 0xff, 0xd9])
}

describe('jpegInfo', () => {
  it('reads size and channels', () => {
    expect(jpegInfo(fakeJpeg(640, 200))).toEqual({ width: 640, height: 200, components: 3 })
    expect(jpegInfo(fakeJpeg(300, 300, 1))).toEqual({ width: 300, height: 300, components: 1 })
  })
  it('refuses non-JPEGs and CMYK', () => {
    expect(jpegInfo(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0]))).toBeNull()
    expect(jpegInfo(fakeJpeg(10, 10, 4))).toBeNull()
  })
})

describe('fitLogo', () => {
  it('fits a wide or tall logo in the box', () => {
    expect(fitLogo(800, 200, 170, 48)).toEqual({ w: 170, h: 42.5 })
    expect(fitLogo(200, 200, 170, 48)).toEqual({ w: 48, h: 48 })
  })
})

describe('loadQuoteLogo', () => {
  const account = '6ac4fad2-ea2c-45c5-93e9-d5555b6da6fd'
  const other = '11111111-1111-1111-1111-111111111111'
  const admin = (bytes: Uint8Array) =>
    ({ storage: { from: () => ({ download: async () => ({ data: new Blob([bytes as BlobPart]), error: null }) }) } }) as never
  it('loads the workspace’s own upload', async () => {
    const logo = await loadQuoteLogo(admin(fakeJpeg(400, 100)), account, `/api/media/flow-media/account-${account}/logo.jpg`)
    expect(logo?.width).toBe(400)
  })
  it('ignores other workspaces, outside links and empty values', async () => {
    expect(await loadQuoteLogo(admin(fakeJpeg(400, 100)), account, `/api/media/flow-media/account-${other}/logo.jpg`)).toBeNull()
    expect(await loadQuoteLogo(admin(fakeJpeg(400, 100)), account, 'https://example.com/logo.jpg')).toBeNull()
    expect(await loadQuoteLogo(admin(fakeJpeg(400, 100)), account, null)).toBeNull()
  })
})

describe('PDF with a logo', () => {
  const doc: PdfQuote = {
    title: 'Q',
    heading: 'QUOTATION',
    number: 'Q-1',
    logo: { bytes: fakeJpeg(400, 100), width: 400, height: 100, components: 3 },
    business: { name: 'Acme', lines: [] },
    customer: { lines: ['Quotation for', 'Mohan'] },
    meta: [['Number', 'Q-1']],
    subject: null,
    columns: { item: 'Item', qty: 'Qty', rate: 'Rate', discount: 'Disc.', tax: 'GST', amount: 'Amount' },
    lines: [{ name: 'Rack', description: null, qty: '1', rate: '100', discount: '-', tax: '18%', amount: '100' }],
    totals: [{ label: 'Total', value: '118', strong: true }],
    sections: [],
    footer: 'Acme',
    pageLabel: (n, t) => `Page ${n} of ${t}`,
  }
  it('embeds the JPEG once and draws it', () => {
    const s = Buffer.from(renderQuotePdf(doc, null)).toString('latin1')
    expect(s).toContain('/Subtype /Image /Width 400 /Height 100 /ColorSpace /DeviceRGB')
    expect(s).toContain('/Filter /DCTDecode')
    expect(s).toContain('/XObject << /Im1')
    expect(s.match(/\/Subtype \/Image/g)).toHaveLength(1)
  })
  it('has no image without a logo', () => {
    const s = Buffer.from(renderQuotePdf({ ...doc, logo: null }, null)).toString('latin1')
    expect(s).not.toContain('/Subtype /Image')
  })
})
