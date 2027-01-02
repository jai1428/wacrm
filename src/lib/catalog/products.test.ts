import { describe, expect, it } from 'vitest'

import {
  CAPTION_MAX,
  autoMapHeaders,
  categoriesOf,
  checkProduct,
  matchesSearch,
  parseMoney,
  parseProduct,
  priceText,
  productCaption,
  rowsToInput,
  safeMediaUrl,
  type CaptionWords,
  type Product,
} from './products'

const money = (v: number, c: string) => `${c === 'INR' ? '₹' : c + ' '}${v.toLocaleString('en-IN')}`
const words: CaptionWords = {
  onRequest: 'Price on request',
  perUnit: (p, u) => `${p} / ${u}`,
  price: 'Price',
  minOrder: (q, u) => `Minimum order: ${q}${u ? ` ${u}` : ''}`,
  inStock: (q) => `In stock: ${q}`,
  outOfStock: 'Out of stock',
  more: 'More',
}

function product(o: Partial<Product> = {}): Product {
  return {
    id: 'p1', name: 'Steel rack', sku: 'SR-1', category: 'Racks', description: null, priceType: 'fixed', price: 1200, priceMax: null,
    currency: 'INR', unit: null, minOrder: null, taxRate: 18, taxCode: '9403', specs: [], images: [], brochureUrl: null, brochureName: null,
    link: null, stock: null, active: true, source: 'manual', updatedAt: '', ...o,
  }
}

describe('parseMoney', () => {
  it('reads numbers and money text', () => {
    expect(parseMoney(1250.456)).toBe(1250.46)
    expect(parseMoney('₹1,25,000.50')).toBe(125000.5)
    expect(parseMoney('Rs. 499')).toBe(499)
    expect(parseMoney('abc')).toBeNull()
    expect(parseMoney('')).toBeNull()
  })
})

describe('checkProduct', () => {
  const ok = (input: Record<string, unknown>) => {
    const r = checkProduct(input, { currency: 'INR' })
    if (!r.ok) throw new Error(JSON.stringify(r.errors))
    return r.row
  }

  it('fills defaults and tidies text', () => {
    const row = ok({ name: '  Steel   rack ', price: '₹1,200', sku: ' SR-1 ' })
    expect(row).toMatchObject({ name: 'Steel rack', sku: 'SR-1', price_type: 'fixed', price: 1200, price_max: null, currency: 'INR', active: true, specs: [], images: [] })
  })

  it('needs a name and a price that fits the kind of price', () => {
    const bad = checkProduct({ priceType: 'range', price: 500, priceMax: 100 }, { currency: 'INR' })
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.errors).toMatchObject({ name: 'nameRequired', price_max: 'rangeInvalid' })
    const noPrice = checkProduct({ name: 'X' }, { currency: 'INR' })
    expect(!noPrice.ok && noPrice.errors.price).toBe('priceRequired')
    expect(ok({ name: 'Custom sofa', priceType: 'on_request', price: 900 })).toMatchObject({ price_type: 'on_request', price: null, price_max: null })
    expect(ok({ name: 'Tiles', priceType: 'range', price: '40', priceMax: '65', unit: 'sq ft' })).toMatchObject({ price: 40, price_max: 65, unit: 'sq ft' })
  })

  it('checks numbers, links and media', () => {
    const r = checkProduct(
      { name: 'X', price: 1, minOrder: 0, taxRate: '120', stock: 2.5, link: 'ftp://x', images: ['javascript:alert(1)'], brochureUrl: 'nope', currency: 'rupees' },
      { currency: 'INR' },
    )
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.errors).toMatchObject({
        min_order: 'minOrderInvalid', tax_rate: 'taxRateInvalid', stock: 'stockInvalid', link: 'linkInvalid',
        images: 'mediaInvalid', brochure_url: 'mediaInvalid', currency: 'currencyInvalid',
      })
    }
    expect(ok({ name: 'X', price: 1, taxRate: '18%', images: ['/api/media/flow-media/account-1/a.jpg', 'https://cdn.x/y.png'], brochureUrl: '/api/media/flow-media/account-1/b.pdf', brochureName: 'Brochure.pdf' }))
      .toMatchObject({ tax_rate: 18, images: ['/api/media/flow-media/account-1/a.jpg', 'https://cdn.x/y.png'], brochure_name: 'Brochure.pdf' })
  })

  it('keeps specs that have both a label and a value', () => {
    expect(ok({ name: 'X', price: 1, specs: [{ label: 'Size', value: '4 x 6 ft' }, { label: '', value: 'x' }, { label: 'Finish', value: ' ' }] }).specs).toEqual([
      { label: 'Size', value: '4 x 6 ft' },
    ])
  })
})

describe('safeMediaUrl', () => {
  it('allows our media and web links only', () => {
    expect(safeMediaUrl('/api/media/flow-media/account-1/a.jpg')).toBe('/api/media/flow-media/account-1/a.jpg')
    expect(safeMediaUrl('https://x.com/a.png')).toBe('https://x.com/a.png')
    expect(safeMediaUrl('data:image/png;base64,xx')).toBeNull()
    expect(safeMediaUrl('/etc/passwd')).toBeNull()
  })
})

describe('priceText and productCaption', () => {
  it('writes each kind of price', () => {
    expect(priceText(product(), money, words)).toBe('₹1,200')
    expect(priceText(product({ priceType: 'range', price: 40, priceMax: 65, unit: 'sq ft' }), money, words)).toBe('₹40 – ₹65 / sq ft')
    expect(priceText(product({ priceType: 'on_request', price: null }), money, words)).toBe('Price on request')
  })

  it('builds a short WhatsApp card', () => {
    const text = productCaption(
      product({ minOrder: 10, unit: 'pcs', stock: 0, description: 'Heavy duty.', specs: [{ label: 'Height', value: '6 ft' }], link: 'https://shop.x/rack' }),
      money,
      words,
    )
    expect(text).toBe('*Steel rack*\nPrice: ₹1,200 / pcs\nMinimum order: 10 pcs\nOut of stock\n\nHeavy duty.\n\n• Height: 6 ft\n\nMore: https://shop.x/rack')
    expect(productCaption(product({ description: 'x'.repeat(3000), specs: Array.from({ length: 30 }, (_, i) => ({ label: `L${i}`, value: 'v'.repeat(150) })) }), money, words).length)
      .toBeLessThanOrEqual(CAPTION_MAX)
  })
})

describe('spreadsheet import', () => {
  it('maps common headings, specs and leaves the rest out', () => {
    expect(autoMapHeaders(['Product Name', 'SKU', 'MRP', 'GST %', 'HSN Code', 'MOQ', 'Spec: Size', 'Colour (spec)', 'Notes', '', 'Image URL'])).toEqual([
      'name', 'sku', 'price', 'taxRate', 'taxCode', 'minOrder', { spec: 'Size' }, { spec: 'Colour' }, null, null, 'image',
    ])
    // The same field is taken once.
    expect(autoMapHeaders(['Price', 'Rate'])).toEqual(['price', null])
  })

  it('turns rows into product input, reading ranges and "on request"', () => {
    const cols = autoMapHeaders(['Name', 'Price', 'Unit', 'Spec: Size', 'Image', 'Active'])
    const input = rowsToInput(
      [
        ['Tiles', '40-65', 'sq ft', '2x2', 'https://a/1.jpg, https://a/2.jpg', 'yes'],
        [null, null, null, null, null, null],
        ['Custom sofa', 'On request', null, null, null, 'draft'],
        ['Rack', 1200, 'pcs', null, null, null],
      ],
      cols,
    )
    expect(input).toHaveLength(3)
    expect(input[0]).toMatchObject({ name: 'Tiles', price: '40', priceMax: '65', priceType: 'range', unit: 'sq ft', specs: [{ label: 'Size', value: '2x2' }], images: ['https://a/1.jpg', 'https://a/2.jpg'], active: true })
    expect(input[1]).toMatchObject({ name: 'Custom sofa', priceType: 'on_request', active: false })
    expect(input[2]).toMatchObject({ name: 'Rack', price: 1200, priceType: 'fixed' })
    const checked = input.map((i) => checkProduct(i, { currency: 'INR' }))
    expect(checked.every((c) => c.ok)).toBe(true)
  })
})

describe('parseProduct, categories and search', () => {
  it('reads a row and finds products', () => {
    const p = parseProduct({ id: 'a', name: 'Rack', price_type: 'weird', price: '12.50', specs: [{ label: 'A', value: 'B' }, { x: 1 }], images: ['u', 3], active: null, category: ' ' })
    expect(p).toMatchObject({ priceType: 'fixed', price: 12.5, specs: [{ label: 'A', value: 'B' }], images: ['u'], active: true, category: null })
    expect(categoriesOf([{ category: 'Racks' }, { category: 'racks' }, { category: null }, { category: 'Bins' }])).toEqual(['Bins', 'Racks'])
    expect(matchesSearch(product({ description: 'Heavy duty steel' }), 'steel HEAVY')).toBe(true)
    expect(matchesSearch(product(), 'sofa')).toBe(false)
    expect(matchesSearch(product(), '  ')).toBe(true)
  })
})
